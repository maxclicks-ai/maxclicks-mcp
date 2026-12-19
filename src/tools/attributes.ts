import { z } from 'zod';
import type { AttributeUpdateParams, Maxclicks, StoredAttributeDefinition } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  aiSpendCapSentence,
  attributeKeyField,
  idempotencyKeyField,
  limitField,
  offsetField,
  readOnlyAnnotations,
  schemaField,
  storedAttributeDefinitionField,
} from './shared.js';

const listAttributesInput = z.object({
  schema: schemaField,
  limit: limitField,
  offset: offsetField,
});
const attributeInput = z.object({ schema: schemaField, key: attributeKeyField });
const createAttributeInput = z.object({
  schema: schemaField,
  key: z
    .string()
    .min(1)
    .max(100)
    .describe(
      '1 to 100 characters, no spaces or quotes, not a base attribute key. It never changes.'
    ),
  label: z.string().min(1).describe('The label people see.'),
  description: z.string().nullable().optional().describe('A description for people.'),
  definition: storedAttributeDefinitionField
    .optional()
    .describe(
      'For a stored attribute: its definition. Send exactly one of definition and requirements.'
    ),
  requirements: z
    .string()
    .min(1)
    .optional()
    .describe(
      'For an evaluated attribute: what it should calculate, in plain language. A model generates the calculation; the expression is never returned.'
    ),
  idempotencyKey: idempotencyKeyField,
});
const updateAttributeInput = z.object({
  schema: schemaField,
  key: attributeKeyField,
  label: z.string().min(1).optional().describe('A new label.'),
  description: z.string().nullable().optional().describe('A new description. Null clears it.'),
  sequence: z.string().optional().describe('A new ordering value, as list_attributes returns it.'),
  definition: storedAttributeDefinitionField
    .optional()
    .describe('The whole new stored definition, classified by the definition-change rules.'),
  idempotencyKey: idempotencyKeyField,
});
const deleteAttributeInput = z.object({
  schema: schemaField,
  key: attributeKeyField,
  idempotencyKey: idempotencyKeyField,
});

export function registerAttributeTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_attributes',
    {
      title: 'List attributes',
      description:
        "List a schema's attributes, base and custom, to learn which keys its records or events accept. If an attribute you need is missing, add it with create_attribute.",
      inputSchema: listAttributesInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().attributes.list(args.schema, args)))
  );

  server.registerTool(
    'get_attribute',
    {
      title: 'Get attribute',
      description:
        "Get one attribute of a schema by its key, with its definition. An evaluated attribute's generated expression is never returned.",
      inputSchema: attributeInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().attributes.get(args.schema, args.key)))
  );

  server.registerTool(
    'create_attribute',
    {
      title: 'Create attribute',
      description: `Add a custom attribute to a schema: a stored attribute from its \`definition\`, or an evaluated attribute from plain-language \`requirements\`. A required (not nullable) attribute on a schema that has records is refused with setup_change_unsupported: add it as nullable. An aggregate attribute is created only in the app. ${aiSpendCapSentence}`,
      inputSchema: createAttributeInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { schema, idempotencyKey: providedKey, definition, requirements, ...parameters } = args;
      return runIdempotentTool(providedKey, async (idempotencyKey) => {
        if ((definition === undefined) === (requirements === undefined))
          throw new Error(
            'Send exactly one of definition (a stored attribute) and requirements (an evaluated attribute).'
          );
        return client().attributes.create(
          schema,
          definition === undefined
            ? { ...parameters, requirements: requirements! }
            : { ...parameters, definition: definition as StoredAttributeDefinition },
          { idempotencyKey }
        );
      });
    }
  );

  server.registerTool(
    'update_attribute',
    {
      title: 'Update attribute',
      description:
        "Change an attribute's label, description, sequence or stored definition. Call list_attribute_usages first: it is the preview. Presentation changes and widenings (new options, wider bounds, nullable) apply at once. Any other definition change is a conversion of data the workspace already holds: it is refused with entity_in_use while anything uses the attribute (`error.issues` lists each use) and with stored_values_incompatible when stored values do not fit. A key never changes, and an evaluated or aggregate calculation does not change here.",
      inputSchema: updateAttributeInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      const { schema, key, idempotencyKey: providedKey, definition, ...parameters } = args;
      const update: AttributeUpdateParams = {
        ...parameters,
        ...(definition === undefined
          ? {}
          : { definition: definition as StoredAttributeDefinition }),
      };
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().attributes.update(schema, key, update, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'delete_attribute',
    {
      title: 'Delete attribute',
      description:
        'Delete a custom attribute and its value on every record. It cannot be undone: call list_attribute_usages, then confirm with the user. It is refused with entity_in_use while anything uses the attribute, and with entity_in_use, setup_change_compatibility_unavailable or setup_change_record_preparation_pending while the usage check could not finish, and on an event schema that has events (history_rewrite_unsupported).',
      inputSchema: deleteAttributeInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().attributes.delete(args.schema, args.key, { idempotencyKey })
      )
  );

  server.registerTool(
    'list_attribute_usages',
    {
      title: 'List attribute usages',
      description:
        'List what uses an attribute, the preview for update_attribute and delete_attribute: `blocking` holds the uses that refuse a conversion or a deletion, `warnings` the ones that only mention it (a webhook receiver, an integration, an AI instruction), and `complete` is false when the check could not finish, which counts as in use.',
      inputSchema: attributeInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () => jsonResult(await client().attributes.usages(args.schema, args.key)))
  );
}

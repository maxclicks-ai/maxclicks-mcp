import { z } from 'zod';
import type { Maxclicks, StoredAttributeDefinition } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  idempotencyKeyField,
  limitField,
  offsetField,
  readOnlyAnnotations,
  schemaField,
  storedAttributeField,
} from './shared.js';

const listSchemasInput = z.object({
  type: z
    .array(z.enum(['contact', 'object', 'event']))
    .optional()
    .describe('Only schemas of these types.'),
  limit: limitField,
  offset: offsetField,
});

const getSchemaInput = z.object({ schema: schemaField });
const createSchemaInput = z.object({
  type: z.enum(['contact', 'object', 'event']).describe('What the schema describes.'),
  name: z.string().min(1).describe('The singular name, for example "Order".'),
  namePlural: z.string().min(1).describe('The plural name, for example "Orders".'),
  slug: z
    .string()
    .min(1)
    .describe('Lowercase letters, digits and hyphens, unique in the workspace. It never changes.'),
  description: z.string().nullable().optional().describe('A description for people.'),
  attributes: z
    .array(storedAttributeField)
    .optional()
    .describe(
      'Stored attributes created with the schema. Add an evaluated attribute afterwards with create_attribute.'
    ),
  idempotencyKey: idempotencyKeyField,
});
const updateSchemaInput = z.object({
  schema: schemaField,
  name: z.string().min(1).optional().describe('A new singular name.'),
  namePlural: z.string().min(1).optional().describe('A new plural name.'),
  description: z.string().nullable().optional().describe('A new description. Null clears it.'),
  idempotencyKey: idempotencyKeyField,
});

export function registerSchemaTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_schemas',
    {
      title: 'List schemas',
      description:
        "List the workspace's schemas (contact, object and event) with their ids, slugs, types and attribute counts. Every record and event belongs to a schema, so start here to learn the data model.",
      inputSchema: listSchemasInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().schemas.list(args)))
  );

  server.registerTool(
    'get_schema',
    {
      title: 'Get schema',
      description: 'Get one schema by id or slug.',
      inputSchema: getSchemaInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().schemas.get(args.schema)))
  );

  server.registerTool(
    'create_schema',
    {
      title: 'Create schema',
      description:
        'Create a contact, object or event schema with its stored attributes, all in one change: either everything is created or nothing is. Its slug never changes, and a schema is deleted only in the app, so confirm the names and slug with the user first. A name or slug another schema uses is refused.',
      inputSchema: createSchemaInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { idempotencyKey: providedKey, attributes, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().schemas.create(
          {
            ...parameters,
            attributes: attributes?.map((attribute) => ({
              ...attribute,
              definition: attribute.definition as StoredAttributeDefinition,
            })),
          },
          { idempotencyKey }
        )
      );
    }
  );

  server.registerTool(
    'update_schema',
    {
      title: 'Update schema',
      description:
        'Rename a schema or change its description. It changes how the schema reads everywhere in the workspace. A slug or a type never changes, and a schema an integration owns is refused (definition_integration_owned).',
      inputSchema: updateSchemaInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      const { schema, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().schemas.update(schema, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'list_schema_usages',
    {
      title: 'List schema usages',
      description:
        'List what uses a schema: `blocking` holds the uses that keep it from being deleted, `warnings` the ones that only mention it, and `complete` is false when the check could not finish, which counts as in use. A schema is deleted only in the app.',
      inputSchema: getSchemaInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().schemas.usages(args.schema)))
  );
}

import { z } from 'zod';
import type { AttributeExpansions, Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  aiModelField,
  aiSpendCapSentence,
  aiThinkingField,
  convertRichToRawField,
  emailContentField,
  idempotencyKeyField,
  ifContentRevisionField,
  judgeField,
  pageInput,
  previewSampleField,
  readOnlyAnnotations,
  sampleDataField,
  secondaryRecipientsSentence,
  sendCapSentence,
  templateFromField,
  transactionalField,
  transactionalSentence,
} from './shared.js';

const idField = z.string().describe('The template id.');

const dataRepresentationField = z
  .array(
    z.union([
      z.object({
        key: z.string().describe('The data key, such as contact.'),
        type: z.literal('record'),
        schema: z.string().describe('The schema id or slug the record belongs to.'),
        isArray: z.boolean().optional().describe('A list of records rather than one.'),
        description: z.string().nullable().optional(),
      }),
      z.object({
        key: z.string().describe('The data key, such as order.'),
        type: z.literal('json'),
        jsonSchema: z.record(z.unknown()).describe('A JSON Schema of the value.'),
        description: z.string().nullable().optional(),
      }),
    ])
  )
  .describe(
    'The data send_template will expect, one property per key: a record of a schema, or a JSON value.'
  );

const recipientDataPathField = z
  .array(z.string())
  .describe(
    'The path to the recipient, a contact record or an email address, for example ["contact"].'
  );

const attributeExpansionsField = z
  .record(z.unknown())
  .optional()
  .describe(
    'Which evaluated attributes to compute before rendering, keyed by evaluated attribute key and nested for record results.'
  );

const getTemplateInput = z.object({ id: idField });
const sendTemplateInput = z.object({
  templateId: z.string().describe('The template id.'),
  data: z
    .record(z.unknown())
    .describe("The template's data, keyed by its data-representation properties."),
  idempotencyKey: idempotencyKeyField,
});
const createTemplateInput = z.object({
  name: z.string().nullable().optional().describe('The template name.'),
  description: z.string().nullable().optional().describe('What the template is for.'),
  transactional: transactionalField,
  communicationTopicId: z
    .string()
    .nullable()
    .optional()
    .describe(
      'The topic of a marketing email (list_topics); a contact who left it is not sent it.'
    ),
  from: templateFromField.optional(),
  content: emailContentField,
  expectedDataRepresentation: dataRepresentationField,
  recipientDataPath: recipientDataPathField,
  attributeExpansions: attributeExpansionsField,
  sampleData: sampleDataField,
  aiModel: aiModelField,
  aiThinking: aiThinkingField,
  brandKitId: z
    .string()
    .nullable()
    .optional()
    .describe("The brand kit to render with; null uses the brand's default."),
  idempotencyKey: idempotencyKeyField,
});
const updateTemplateInput = z.object({
  id: idField,
  ifContentRevision: ifContentRevisionField,
  convertRichToRaw: convertRichToRawField,
  name: z.string().nullable().optional().describe('A new name.'),
  description: z.string().nullable().optional().describe('A new description.'),
  transactional: transactionalField.optional(),
  communicationTopicId: z.string().nullable().optional().describe('A new topic, or null for none.'),
  from: templateFromField.optional(),
  content: emailContentField.optional(),
  expectedDataRepresentation: dataRepresentationField.optional(),
  recipientDataPath: recipientDataPathField.optional(),
  attributeExpansions: attributeExpansionsField,
  sampleData: sampleDataField,
  aiModel: aiModelField,
  aiThinking: aiThinkingField,
  brandKitId: z
    .string()
    .nullable()
    .optional()
    .describe('A new brand kit, or null for the default.'),
  idempotencyKey: idempotencyKeyField,
});
const previewTemplateInput = z.object({
  id: idField,
  samples: z
    .array(previewSampleField)
    .min(1)
    .max(3)
    .describe(
      '1 to 3 samples: real contacts by contactId, or payloads keyed like send_template data.'
    ),
  judge: judgeField,
});
const deleteTemplateInput = z.object({ id: idField });

export function registerTemplateTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_templates',
    {
      title: 'List templates',
      description: "List the workspace's stored message templates, newest first.",
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().templates.list(args)))
  );

  server.registerTool(
    'get_template',
    {
      title: 'Get template',
      description:
        'Get a template by id, with its content, sender, recipient path, expected data representation, contentRevision (pass it as ifContentRevision to update_template), readiness, and the CC, BCC and reply-to addresses a member set.',
      inputSchema: getTemplateInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().templates.get(args.id)))
  );

  server.registerTool(
    'create_template',
    {
      title: 'Create template',
      description: [
        'Create a template with its email from raw MJML or HTML content, then render it once with its sample data: readiness says whether it can be sent and lists its issues. It sends nothing; preview it with preview_template before the first send_template.',
        `transactional: ${transactionalSentence}`,
        secondaryRecipientsSentence,
        "sampleData must be made up, never a real person's data (a contact's address answers sample_data_not_synthetic); without it the sample is generated.",
        aiSpendCapSentence,
      ].join(' '),
      inputSchema: createTemplateInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { idempotencyKey: providedKey, attributeExpansions, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().templates.create(
          {
            ...parameters,
            attributeExpansions: attributeExpansions as AttributeExpansions | undefined,
          },
          { idempotencyKey }
        )
      );
    }
  );

  server.registerTool(
    'update_template',
    {
      title: 'Update template',
      description: [
        "Change a template. Content, when given, is complete (subject and body together). A change to anything a send carries needs ifContentRevision from get_template; a stale one answers template_changed: read it again. Raw content over a rich-editor email answers rich_content_conversion_required unless convertRichToRaw is true, which cannot be undone: ask the user first. Edits are live, with no draft: the next send uses your changes. Editing a template whose sends are held (template_quality_hold) releases the hold.",
        `transactional: ${transactionalSentence}`,
        secondaryRecipientsSentence,
        aiSpendCapSentence,
      ].join(' '),
      inputSchema: updateTemplateInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, idempotencyKey: providedKey, attributeExpansions, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().templates.update(
          id,
          {
            ...parameters,
            attributeExpansions: attributeExpansions as AttributeExpansions | undefined,
          },
          { idempotencyKey }
        )
      );
    }
  );

  server.registerTool(
    'preview_template',
    {
      title: 'Preview template',
      description: [
        "Render a template for 1 to 3 samples and see what a send would do, writing nothing: each sample's rendered subject, preview text, HTML and text, whether it would reach the recipient and why not (unsubscribed, not in the topic, suppressed, including a suppressed CC or BCC copy), the validators' verdicts and the cost estimate. With judge it also runs the claim check: claims lists each claim the email makes, what supports it and whether it is critical. Show the user the rendered email before send_template. It renders real recipients' data, so it needs Write; a contact being erased answers not_found.",
        'It is not read-only: with judge, or for content with an Adaptyle prompt, it uses AI credits. ' +
          aiSpendCapSentence,
      ].join(' '),
      inputSchema: previewTemplateInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, ...parameters } = args;
      return runTool(async () => jsonResult(await client().templates.preview(id, parameters)));
    }
  );

  server.registerTool(
    'delete_template',
    {
      title: 'Delete template',
      description:
        'Delete a template that was never sent, with its email. A template with a send answers template_already_sent and is kept.',
      inputSchema: deleteTemplateInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => runTool(async () => jsonResult(await client().templates.delete(args.id)))
  );

  server.registerTool(
    'send_template',
    {
      title: 'Send template',
      description: [
        'Send a stored template now. The email reaches a real person and cannot be recalled. `data` is keyed by the template\'s expected data representation (for example a `contact`). A contact created through `data` starts unsubscribed, and a marketing template is refused for an unsubscribed recipient (`recipient_not_subscribed`); to subscribe the contact in the same call, give it `subscriptions: ["email"]` with `consent.source`. The send is synchronous. Retry with the same idempotencyKey and data.',
        "The send is checked for claims the recipient's record does not support. A critical claim answers template_send_unsupported_claim with `error.issues` naming each claim, and sends nothing: tell the user which claim, fix the data or the content, and send with a new idempotencyKey. template_quality_hold means AI-written content claimed something unsupported: no send of it goes out until the template is edited with update_template.",
        sendCapSentence,
        "Its rendering counts toward the daily AI spend cap the same way (api_key_ai_spend_cap_reached). After the reset, or once an Admin raised the cap, the same arguments and `idempotencyKey` send. Under a flat render price, render_failure_budget_exhausted means the workspace's failed renders reached today's ceiling: nothing was rendered; tell the user, and send with the same arguments and `idempotencyKey` after 00:00 UTC.",
      ].join(' '),
      inputSchema: sendTemplateInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().templates.send(args.templateId, { data: args.data }, { idempotencyKey })
      )
  );
}

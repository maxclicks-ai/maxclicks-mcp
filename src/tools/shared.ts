import { z } from 'zod';

export const readOnlyAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const adminPermissionSentence =
  "Requires the Admin permission (an admin's API key, or an OAuth connection granted Admin).";

export const aiSpendCapSentence =
  "AI generation uses credits and counts toward the connection's daily AI spend cap: over the cap it answers api_key_ai_spend_cap_reached with `error.resetsAt`; tell the user instead of retrying, because the cap resets at 00:00 UTC and only a workspace Admin raises it, in the app.";

export const sendCapSentence =
  "Each recipient, and each CC and BCC copy, counts toward the connection's daily send cap: over the cap it answers api_key_send_cap_reached with `error.resetsAt` and sends nothing; tell the user instead of retrying, because the cap resets at 00:00 UTC and only a workspace Admin raises it, in the app.";

/**
 * The tools whose API operation requires the Admin permission, reads included. A connection without Admin gets the
 * `insufficient_scope` step-up challenge before such a call is dispatched.
 */
export const adminToolNames: ReadonlySet<string> = new Set([
  'list_suppressions',
  'create_suppression',
  'delete_suppression',
  'batch_create_suppressions',
  'batch_delete_suppressions',
  'erase_contacts_by_email',
  'list_api_keys',
  'get_api_key',
  'update_api_key',
  'revoke_api_key',
]);

export const limitField = z
  .number()
  .int()
  .min(1)
  .max(200)
  .optional()
  .describe('Page size, 1 to 200 (default 50).');

export const offsetField = z
  .number()
  .int()
  .min(0)
  .max(10000)
  .optional()
  .describe('Rows to skip, 0 to 10000 (default 0).');

export const paginationField = z
  .enum(['offset', 'cursor'])
  .optional()
  .describe(
    'offset (default) pages with limit and offset and stops at 10,000 rows; cursor pages by cursor with no cap. Use cursor to read a list larger than 10,000 rows.'
  );

export const cursorField = z
  .string()
  .optional()
  .describe(
    "The previous page's `pagination.nextCursor`, unchanged, to continue paging by cursor. Keep the other inputs the same."
  );

export const schemaField = z.string().describe('The schema id or slug.');

export const attributeKeyField = z
  .string()
  .min(1)
  .describe('The attribute key, as list_attributes returns it.');

export const storedAttributeDefinitionField = z
  .object({
    type: z
      .enum([
        'string',
        'number',
        'decimal',
        'boolean',
        'date time',
        'date only',
        'time only',
        'string array',
        'json',
      ])
      .describe('The stored type. Use string with a format for an email, phone or URL.'),
    nullable: z
      .boolean()
      .describe(
        'Whether a record may leave it empty. On a schema that already has records, add an attribute as nullable.'
      ),
  })
  .passthrough()
  .describe(
    'A stored definition, shaped like the definitions list_attributes returns: `type`, `nullable`, and for a string `format` and `multiLine`, for a json `jsonSchema`, and optional `autoFill`. An evaluated or aggregate definition is not accepted.'
  );

export const storedAttributeField = z.object({
  key: z
    .string()
    .min(1)
    .max(100)
    .describe(
      '1 to 100 characters, no spaces or quotes, not a base attribute key. It never changes.'
    ),
  label: z.string().min(1).describe('The label people see.'),
  description: z.string().nullable().optional().describe('A description for people.'),
  definition: storedAttributeDefinitionField,
});

export const recordInputField = z
  .record(z.unknown())
  .describe(
    'The record fields, flat: base fields and custom attribute keys at the top level. Custom attributes must already exist on the schema (see list_attributes). On a contact, `subscriptions: ["email"]` subscribes the contact and requires `consent`: `source` (required, up to 200 characters: where and how the person agreed), and optionally `capturedAt` (ISO date-time), `text` (the wording they agreed to), `url`, `ipAddress`, `userAgent` and `optInLevel` ("single" or "double").'
  );

export const idempotencyKeyField = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[\x21-\x7e]+$/, 'Use printable ASCII characters without spaces.')
  .optional()
  .describe(
    'Identifies this request so the change is applied once. Omit it for a new request: one is generated and returned in the result. To retry a call that failed or timed out, call again with the idempotencyKey it returned.'
  );

/**
 * Every session registers every tool, so input schemas are built once here and in each tool module rather
 * than inside the registrations: a raw shape makes the SDK build a new schema object per session.
 */
export const pageInput = z.object({ limit: limitField, offset: offsetField });

export const transactionalSentence =
  'Only for messages the recipient needs whatever their consent (a receipt, a password reset). A transactional email reaches contacts who unsubscribed or complained and suppressed addresses, erasure stops included; only bounces stop it. Whoever writes the content sets it.';

export const secondaryRecipientsSentence =
  'It carries no CC, BCC or reply-to address: only a member of the workspace adds one, in the app, and the reads return the ones a member set.';

export const transactionalField = z.boolean().describe(transactionalSentence);

export const liftSentence =
  'Rates and lifts are fractions (0.018 is 1.8 points). Read `summary` and tell the user what it says: it never claims a lift whose confidence interval includes zero, so never claim one yourself from the numbers. status is disabled (no complete plan, so nobody is held out), not_started, collecting (provisional), final (frozen) or insufficient (a group too small for intervals). Only native events fired with a contactId count, and only when both their occurredAt and the time maxclicks received them fall inside the window.';

export const holdoutField = z
  .object({
    percent: z
      .number()
      .min(1)
      .max(50)
      .describe(
        'The share of eligible recipients held out, 1 to 50 percent, at most two decimals.'
      ),
  })
  .nullable()
  .describe(
    'Hold out a share of the eligible recipients, sent nothing, to measure lift against; each address lands in one group. Null turns the holdout off.'
  );

export const conversionField = z
  .object({
    event: z
      .string()
      .min(1)
      .describe(
        'A native event schema of the workspace, by id or slug (list_schemas). A collected event cannot be measured yet.'
      ),
    windowHours: z
      .number()
      .int()
      .min(24)
      .max(720)
      .describe('How long after the send an event counts, in hours: 24 to 720 (168 is 7 days).'),
  })
  .nullable()
  .describe('The conversion the holdout measures, or null to clear it.');

export const emailContentField = z
  .object({
    bodyFormat: z.enum(['mjml', 'html']).describe("The body format. The rich editor is the app's."),
    subject: z
      .string()
      .min(1)
      .describe('The subject line. Liquid such as {{ contact.firstName }} is allowed.'),
    body: z
      .string()
      .min(1)
      .describe('The whole MJML or HTML body. Liquid and Adaptyle prompts are allowed.'),
  })
  .describe(
    'Complete raw content: subject and body are written together, never one alone. Rich-editor content answers invalid_content.'
  );

export const templateFromField = z
  .union([
    z.object({
      type: z.literal('domain'),
      domainId: z.string().describe('A verified domain id (list_domains).'),
      code: z.string().describe('The local part of the address, before the @.'),
      name: z.string().nullable().optional().describe('The display name.'),
    }),
    z.object({
      type: z.literal('sender'),
      senderId: z.string().describe('A saved sender profile id (list_senders).'),
    }),
  ])
  .nullable()
  .describe('The sender: a verified domain with a local part, or a saved sender profile.');

export const sampleDataField = z
  .record(z.unknown())
  .nullable()
  .optional()
  .describe(
    "Made-up data the email is rendered with for its sample, keyed like send_template's data. A record in it is whole: a contact carries id, fullName, firstName, lastName, avatarUrl, userId, email, phone, subscriptions, topicIds, notes and tags (null or empty where it has none) and every custom attribute that is not nullable; a missing field answers 400 naming it. It must be made up: invented names, addresses and values, never a real person's. A contact's address answers sample_data_not_synthetic. Omit it to have it generated, which uses AI credits."
  );

export const ifContentRevisionField = z
  .string()
  .optional()
  .describe(
    'The contentRevision you last read (get_template, get_broadcast_email, get_workflow_step_email). Required to change content, transactional, topic, sender, data or AI settings; a stale one answers template_changed: read again and retry.'
  );

export const convertRichToRawField = z
  .boolean()
  .optional()
  .describe(
    "Set true only when the user agrees to replace an email written in the app's rich editor with raw content: it cannot be undone. Without it that write answers rich_content_conversion_required."
  );

export const aiThinkingField = z
  .enum(['off', 'low', 'medium', 'high'])
  .nullable()
  .optional()
  .describe(
    "How much the model reasons before writing an Adaptyle prompt's text; null keeps the workspace default."
  );

export const aiModelField = z
  .string()
  .nullable()
  .optional()
  .describe(
    'The model that writes the text of Adaptyle prompts; null keeps the workspace default.'
  );

export const previewSampleField = z.union([
  z.object({ contactId: z.string().describe('A real contact to render for.') }),
  z
    .object({ data: z.record(z.unknown()).describe("A payload keyed like send_template's data.") })
    .describe('A payload to render, looked up but never written.'),
]);

export const judgeField = z
  .boolean()
  .optional()
  .describe(
    "Also run the claim check on each rendered sample, as a send would. It uses AI credits and counts toward the connection's daily AI spend cap."
  );

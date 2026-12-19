import { z } from 'zod';
import type { Maxclicks, RecordInput } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  cursorField,
  idempotencyKeyField,
  limitField,
  offsetField,
  paginationField,
  readOnlyAnnotations,
  recordInputField,
  schemaField,
} from './shared.js';

const idField = z.string().describe('The record platform id.');
const deletionOperationIdField = z
  .string()
  .describe('The deletion `operationId` that delete_record returned.');

const listRecordsInput = z.object({
  schema: schemaField,
  pagination: paginationField,
  cursor: cursorField,
  limit: limitField,
  offset: offsetField,
  email: z
    .string()
    .optional()
    .describe('Contact schemas: only the contacts with exactly this email address.'),
  phone: z
    .string()
    .optional()
    .describe('Contact schemas: only the contacts with this phone number.'),
  userId: z.string().optional().describe('Contact schemas: only the contact with this userId.'),
  tag: z
    .array(z.string())
    .min(1)
    .optional()
    .describe('Only the records carrying every one of these tags.'),
  subscribed: z
    .enum(['email', 'none'])
    .optional()
    .describe(
      'Contact schemas: email keeps the contacts subscribed to email; none keeps the contacts subscribed to no channel.'
    ),
  externalId: z
    .string()
    .optional()
    .describe('Object schemas: only the object with this externalId.'),
  createdAfter: z
    .string()
    .optional()
    .describe('Only records created after this instant (ISO 8601).'),
  createdBefore: z
    .string()
    .optional()
    .describe('Only records created before this instant (ISO 8601).'),
  updatedAfter: z
    .string()
    .optional()
    .describe('Only records last updated after this instant (ISO 8601).'),
  updatedBefore: z
    .string()
    .optional()
    .describe('Only records last updated before this instant (ISO 8601).'),
});
const getRecordInput = z.object({ schema: schemaField, id: idField });
const writeRecordInput = z.object({
  schema: schemaField,
  input: recordInputField,
  idempotencyKey: idempotencyKeyField,
});
const upsertRecordsBatchInput = z.object({
  schema: schemaField,
  records: z
    .array(z.record(z.unknown()))
    .min(1)
    .max(500)
    .describe(
      '1 to 500 records of the schema, each flat like upsert_record `input` and each naming an identity: a contact id, userId, email or phone, or an object id or externalId. Subscribing a contact requires `consent.source`, per record.'
    ),
  idempotencyKey: idempotencyKeyField,
});
const updateRecordInput = z.object({ schema: schemaField, id: idField, input: recordInputField });
const deleteRecordInput = z.object({
  schema: schemaField,
  id: idField,
  idempotencyKey: idempotencyKeyField,
});
const recordDeletionInput = z.object({ operationId: deletionOperationIdField });
const auditTrailInput = z.object({
  schema: schemaField,
  id: idField,
  channel: z.enum(['email']).optional().describe('Only entries for this communication channel.'),
  limit: limitField,
  offset: offsetField,
});

export function registerRecordTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_records',
    {
      title: 'List records',
      description:
        'List the records (contacts or objects) in a schema, oldest first, one page at a time, optionally filtered; filters combine with AND, and custom attributes are not filterable (use a segment). Offset pages stop at 10,000 rows: to read more, set `pagination` to `cursor`, then pass each `pagination.nextCursor` as `cursor`. An offset page also returns `nextCursor`, so you can switch to cursor paging from it.',
      inputSchema: listRecordsInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () => {
        const { schema, pagination, cursor, limit, offset, ...filters } = args;
        if (pagination === 'offset' && cursor !== undefined)
          throw new Error(
            'A cursor continues cursor paging. Leave pagination out, or set it to "cursor", when you pass a cursor.'
          );
        if (pagination === 'cursor' || cursor !== undefined)
          return pageResult(
            await client().records.list(schema, { ...filters, pagination: 'cursor', cursor, limit })
          );
        return pageResult(await client().records.list(schema, { ...filters, limit, offset }));
      })
  );

  server.registerTool(
    'get_record',
    {
      title: 'Get record',
      description: 'Get one record by its platform id.',
      inputSchema: getRecordInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().records.get(args.schema, args.id)))
  );

  server.registerTool(
    'create_record',
    {
      title: 'Create record',
      description:
        "Create a record, failing if one of its identifiers already exists. Contacts are identified by userId, then email, then phone; objects by externalId. A contact created without `subscriptions` starts unsubscribed; subscribing it requires `consent.source` (see `input`). To create or update instead, use upsert_record. AI auto-fill of a missing value counts toward the connection's daily AI spend cap.",
      inputSchema: writeRecordInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().records.create(args.schema, args.input as RecordInput, { idempotencyKey })
      )
  );

  server.registerTool(
    'upsert_record',
    {
      title: 'Upsert record',
      description:
        "Create a record, or update the one its identifiers match; the values you send overwrite stored ones. Contacts match by id, then userId, then email, then phone; objects by id, then externalId. A contact created without `subscriptions` starts unsubscribed; subscribing it requires `consent.source` (see `input`). Identifier changes that were skipped come back as warnings. AI auto-fill of a missing value counts toward the connection's daily AI spend cap.",
      inputSchema: writeRecordInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().records.upsert(args.schema, args.input as RecordInput, { idempotencyKey })
      )
  );

  server.registerTool(
    'upsert_records_batch',
    {
      title: 'Upsert records (batch)',
      description:
        'Create or update 1 to 500 records of one schema in one call, each matched like upsert_record, for migrating a list; the values you send overwrite stored ones. One bad record never fails the batch: each gets a result in order with its `status` (`created`, `updated`, `failed`, `conflict`, `not_attempted`, or the status for an id that matches no record) and, when it was not written, a code and a fixed sentence, never the record itself. A record without an identity fails with identity_required, and one that needs AI auto-fill fails with ai_autofill_requires_single_write: supply the value or use upsert_record. Retry a failed call with the same `idempotencyKey` and records, which never writes a record twice; send `not_attempted` records again with a new key. Each written record starts its workflows and webhooks like a single write.',
      inputSchema: upsertRecordsBatchInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().records.batchUpsert(args.schema, args.records as RecordInput[], { idempotencyKey })
      )
  );

  server.registerTool(
    'update_record',
    {
      title: 'Update record',
      description:
        "Update a record by its platform id. Only the keys you send change, and an explicit null clears a nullable field. Adding `email` to a contact's `subscriptions` requires `consent.source` (see `input`).",
      inputSchema: updateRecordInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(async () =>
        jsonResult(await client().records.update(args.schema, args.id, args.input as RecordInput))
      )
  );

  server.registerTool(
    'delete_record',
    {
      title: 'Delete record',
      description:
        'Request the deletion of a record by its platform id. Deletion is asynchronous: the result is the deletion operation (`operationId`, `status`, `canCancel`). Follow it with get_record_deletion; while `canCancel` is true, cancel_record_deletion stops it.',
      inputSchema: deleteRecordInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().records.delete(args.schema, args.id, { idempotencyKey })
      )
  );

  server.registerTool(
    'get_record_deletion',
    {
      title: 'Get record deletion',
      description:
        "Read a record deletion's status: pending, blocked, completed or cancelled, with `canCancel` and a `message` that explains it.",
      inputSchema: recordDeletionInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().records.getDeletion(args.operationId)))
  );

  server.registerTool(
    'cancel_record_deletion',
    {
      title: 'Cancel record deletion',
      description:
        'Cancel a record deletion before the record is removed. Possible only while the deletion reports `canCancel: true`.',
      inputSchema: recordDeletionInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(async () => jsonResult(await client().records.cancelDeletion(args.operationId)))
  );

  server.registerTool(
    'get_contact_audit_trail',
    {
      title: 'Get contact audit trail',
      description:
        "List a contact's consent and communication audit trail, newest first: each subscription change with who made it and its consent context. Contact schemas only.",
      inputSchema: auditTrailInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () =>
        pageResult(
          await client().records.auditTrail(args.schema, args.id, {
            channel: args.channel,
            limit: args.limit,
            offset: args.offset,
          })
        )
      )
  );
}

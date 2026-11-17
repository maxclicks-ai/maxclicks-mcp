import { z } from 'zod';
import type { Maxclicks, RecordInput } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  idempotencyKeyField,
  limitField,
  offsetField,
  readOnlyAnnotations,
  recordInputField,
  schemaField,
} from './shared.js';

const idField = z.string().describe('The record platform id.');
const deletionOperationIdField = z
  .string()
  .describe('The deletion `operationId` that delete_record returned.');

const listRecordsInput = z.object({ schema: schemaField, limit: limitField, offset: offsetField });
const getRecordInput = z.object({ schema: schemaField, id: idField });
const writeRecordInput = z.object({
  schema: schemaField,
  input: recordInputField,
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
        'List the records (contacts or objects) in a schema, oldest first, one page at a time.',
      inputSchema: listRecordsInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().records.list(args.schema, args)))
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
        'Create a record, failing if one of its identifiers already exists. Contacts are identified by userId, then email, then phone; objects by externalId. A contact created without `subscriptions` starts unsubscribed; subscribing it requires `consent.source` (see `input`). To create or update instead, use upsert_record.',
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
        'Create a record, or update the one its identifiers match; the values you send overwrite stored ones. Contacts match by id, then userId, then email, then phone; objects by id, then externalId. A contact created without `subscriptions` starts unsubscribed; subscribing it requires `consent.source` (see `input`). Identifier changes that were skipped come back as warnings.',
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

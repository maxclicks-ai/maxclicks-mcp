import { z } from 'zod';
import type { Maxclicks, SuppressionInput } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  adminPermissionSentence,
  idempotencyKeyField,
  limitField,
  offsetField,
  readOnlyAnnotations,
} from './shared.js';

/** Every Public API suppression endpoint requires the Admin permission, reads included. */
export const adminToolNames: ReadonlySet<string> = new Set([
  'list_suppressions',
  'create_suppression',
  'delete_suppression',
  'batch_create_suppressions',
  'batch_delete_suppressions',
]);

const identifierField = z.string().describe('The email address to suppress.');
const reasonField = z
  .enum(['manual', 'legal'])
  .describe(
    'Why the address is suppressed. Only "manual" and "legal" can be created through the API.'
  );
const notesField = z
  .string()
  .nullable()
  .optional()
  .describe('An optional note that explains the suppression.');

const listSuppressionsInput = z.object({
  identifier: z.string().optional().describe('Only the suppressions of this email address.'),
  limit: limitField,
  offset: offsetField,
});
const suppressionInput = z.object({
  identifier: identifierField,
  reason: reasonField,
  notes: notesField,
});
const deleteSuppressionInput = z.object({
  id: z.string().describe('The suppression id.'),
  idempotencyKey: idempotencyKeyField,
});
const batchCreateSuppressionsInput = z.object({
  suppressions: z
    .array(suppressionInput)
    .min(1)
    .max(100)
    .describe('1 to 100 suppressions to create.'),
  idempotencyKey: idempotencyKeyField,
});
const batchDeleteSuppressionsInput = z.object({
  ids: z.array(z.string()).min(1).max(100).describe('1 to 100 suppression ids to remove.'),
  idempotencyKey: idempotencyKeyField,
});

export function registerSuppressionTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_suppressions',
    {
      title: 'List suppressions',
      description: `List the workspace's suppressions (addresses it never emails), newest first, optionally for one address. ${adminPermissionSentence}`,
      inputSchema: listSuppressionsInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().suppressions.list(args)))
  );

  server.registerTool(
    'create_suppression',
    {
      title: 'Create suppression',
      description: `Suppress an email address so the workspace never emails it. ${adminPermissionSentence}`,
      inputSchema: suppressionInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => runTool(async () => jsonResult(await client().suppressions.create(args)))
  );

  server.registerTool(
    'delete_suppression',
    {
      title: 'Delete suppression',
      description: `Remove a suppression by id, so the address can be emailed again. ${adminPermissionSentence}`,
      inputSchema: deleteSuppressionInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().suppressions.delete(args.id, { idempotencyKey })
      )
  );

  server.registerTool(
    'batch_create_suppressions',
    {
      title: 'Create suppressions (batch)',
      description: `Suppress 1 to 100 email addresses, each processed on its own. Returns a result per item and a summary. ${adminPermissionSentence}`,
      inputSchema: batchCreateSuppressionsInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().suppressions.batchCreate(args.suppressions as SuppressionInput[], {
          idempotencyKey,
        })
      )
  );

  server.registerTool(
    'batch_delete_suppressions',
    {
      title: 'Delete suppressions (batch)',
      description: `Remove 1 to 100 suppressions by id, each checked like a single removal, so those addresses can be emailed again. Returns a result per item and a summary. ${adminPermissionSentence}`,
      inputSchema: batchDeleteSuppressionsInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().suppressions.batchDelete(args.ids, { idempotencyKey })
      )
  );
}

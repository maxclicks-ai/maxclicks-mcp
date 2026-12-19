import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runTool } from './helpers.js';
import { cursorField, readOnlyAnnotations } from './shared.js';

const approvalIdField = z
  .string()
  .describe(
    'The approval request id: `error.approval.id` of the call that answered approval_required.'
  );

const approvalStatusField = z.enum([
  'pending',
  'approved',
  'declined',
  'expired',
  'cancelled',
  'consumed',
]);
const approvalKindField = z.enum([
  'broadcast send',
  'broadcast resume',
  'workflow publish',
  'workflow resume',
  'template version send',
  'flagged message',
  'webhook activation',
]);

const listApprovalsInput = z.object({
  status: z
    .array(approvalStatusField)
    .min(1)
    .optional()
    .describe('Only the requests whose status is one of these.'),
  kind: z.array(approvalKindField).min(1).optional().describe('Only the requests of these kinds.'),
  cursor: cursorField,
  limit: z.number().int().min(1).max(100).optional().describe('Page size, 1 to 100 (default 50).'),
});
const approvalInput = z.object({ id: approvalIdField });
const approvalPolicyInput = z.object({});

export function registerApprovalTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_approvals',
    {
      title: 'List approval requests',
      description:
        "List the workspace's approval requests, newest first: the requests that keys, connected apps, integrations and maxinja raised when a go-live needed a member's approval. Cursor-paginated: pass `pagination.nextCursor` as `cursor` for the next page.",
      inputSchema: listApprovalsInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().approvals!.list(args)))
  );

  server.registerTool(
    'get_approval',
    {
      title: 'Get approval request',
      description:
        'Read one approval request: its status, the rules that asked, its target and the summary the member decides on. After a tool answers approval_required, poll this until `status` leaves `pending`; once it is `approved`, call that tool again with the same arguments and the same `idempotencyKey`. `declined`, `expired` and `cancelled` are final: tell the user. Only a member decides, in the app at `url`; no tool approves.',
      inputSchema: approvalInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().approvals!.get(args.id)))
  );

  server.registerTool(
    'cancel_approval',
    {
      title: 'Cancel approval request',
      description:
        'Withdraw a pending, or approved but unused, approval request that this connection raised, when the go-live is no longer wanted. The call it was raised for then answers approval_expired for its idempotencyKey. It cannot be undone.',
      inputSchema: approvalInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => runTool(async () => jsonResult(await client().approvals!.cancel(args.id)))
  );

  server.registerTool(
    'get_approval_policy',
    {
      title: 'Get approval policy',
      description:
        "Read the workspace's approval policy: when a key, a connected app, an integration or maxinja must wait for a member's approval, and who may approve. The first send of new content, workflow publish and resume, and re-arming a broadcast a member stopped always ask. The policy changes only in the app, under Settings > Approvals; no tool changes it.",
      inputSchema: approvalPolicyInput,
      annotations: readOnlyAnnotations,
    },
    () => runTool(async () => jsonResult(await client().approvalPolicy!.get()))
  );
}

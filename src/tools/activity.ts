import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runTool } from './helpers.js';
import { cursorField, readOnlyAnnotations } from './shared.js';

const listAuditEntriesInput = z.object({
  actorKind: z
    .enum([
      'member',
      'api key',
      'oauth connection',
      'maxinja exchange',
      'integration',
      'workflow run',
      'broadcast',
      'contact',
      'system',
    ])
    .optional()
    .describe('Only the entries this kind of actor made.'),
  apiKeyId: z
    .string()
    .optional()
    .describe('Only the entries of this API key or connected app, or `me` for this connection.'),
  assistantExchangeId: z.string().optional().describe('Only the entries of one maxinja exchange.'),
  reportedAgentSession: z
    .string()
    .optional()
    .describe('Only the calls that reported this agent session, such as one MCP session.'),
  entityType: z
    .string()
    .optional()
    .describe(
      'Only the entries about this kind of entity, for example `broadcast` or `workflow run`.'
    ),
  entityId: z
    .string()
    .optional()
    .describe('Only the entries about this entity; pair it with entityType.'),
  requestId: z.string().optional().describe('Only the entries of one request, by its requestId.'),
  action: z
    .string()
    .optional()
    .describe('Only this action, for example `broadcast.send_armed` or `broadcast.unscheduled`.'),
  from: z.string().optional().describe('Only entries created at or after this instant (ISO 8601).'),
  to: z.string().optional().describe('Only entries created before this instant (ISO 8601).'),
  cursor: cursorField,
  limit: z.number().int().min(1).max(100).optional().describe('Page size, 1 to 100 (default 50).'),
});
const auditEntryInput = z.object({ id: z.string().describe('The activity log entry id.') });

export function registerActivityTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_audit_entries',
    {
      title: 'List activity log entries',
      description:
        'List the workspace\'s activity log, newest first: who did what, to which entity, through which surface, with configuration names and counts and never record data. It holds changes and go-lives with their actor, refused attempts with their code, and an entry for each write and each read of record data, written after the answer (a crash can lose one). `apiKeyId: "me"` lists this connection\'s own entries, and filtering by a broadcast shows why it returned to draft (`broadcast.unscheduled`). Cursor-paginated.',
      inputSchema: listAuditEntriesInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().auditEntries.list(args)))
  );

  server.registerTool(
    'get_audit_entry',
    {
      title: 'Get activity log entry',
      description: 'Read one activity log entry by id.',
      inputSchema: auditEntryInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().auditEntries.get(args.id)))
  );
}

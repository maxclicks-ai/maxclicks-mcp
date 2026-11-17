import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  idempotencyKeyField,
  limitField,
  offsetField,
  pageInput,
  readOnlyAnnotations,
} from './shared.js';

const idField = z.string().describe('The broadcast id.');

const audienceField = z
  .union([
    z.object({ type: z.literal('all') }),
    z.object({ type: z.literal('segment'), segmentId: z.string().describe('The segment id.') }),
  ])
  .describe(
    'The audience: `all` targets every contact in the schema, `segment` one segment. A `custom filter` audience is authored in the maxclicks app and cannot be set here.'
  );

const broadcastInput = z.object({ id: idField });
const updateBroadcastInput = z.object({
  id: idField,
  name: z.string().nullable().optional().describe('The broadcast name.'),
  description: z.string().nullable().optional().describe('An internal description.'),
  audience: audienceField.optional(),
  scheduledFor: z
    .string()
    .nullable()
    .optional()
    .describe('ISO 8601 time to send at. Null or omitted leaves the broadcast unscheduled.'),
  idempotencyKey: idempotencyKeyField,
});
const sendBroadcastInput = z.object({
  id: idField,
  scheduledFor: z.string().optional().describe('ISO 8601 time to send at. Omit it to send now.'),
  idempotencyKey: idempotencyKeyField,
});
const broadcastRunsInput = z.object({ id: idField, limit: limitField, offset: offsetField });

export function registerBroadcastTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_broadcasts',
    {
      title: 'List broadcasts',
      description: "List the workspace's broadcasts, newest first.",
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().broadcasts.list(args)))
  );

  server.registerTool(
    'get_broadcast',
    {
      title: 'Get broadcast',
      description: 'Get a broadcast by id.',
      inputSchema: broadcastInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().broadcasts.get(args.id)))
  );

  server.registerTool(
    'update_broadcast',
    {
      title: 'Update broadcast',
      description:
        "Update a broadcast's name, description, audience or schedule. Refused once sending has started. An explicit null clears a nullable field.",
      inputSchema: updateBroadcastInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().broadcasts.update(id, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'send_broadcast',
    {
      title: 'Send broadcast',
      description:
        'Send a broadcast now, or at `scheduledFor`. It emails every contact in its audience, and sent email cannot be recalled. Sending is asynchronous: follow it with get_broadcast, list_broadcast_runs and get_broadcast_metrics.',
      inputSchema: sendBroadcastInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (args) => {
      const { id, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().broadcasts.send(id, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'list_broadcast_runs',
    {
      title: 'List broadcast runs',
      description: "List a broadcast's runs, one reduced record per recipient contact.",
      inputSchema: broadcastRunsInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () =>
        pageResult(
          await client().broadcasts.listRuns(args.id, { limit: args.limit, offset: args.offset })
        )
      )
  );

  server.registerTool(
    'get_broadcast_metrics',
    {
      title: 'Get broadcast metrics',
      description: "Get a broadcast's aggregated email metrics.",
      inputSchema: broadcastInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().broadcasts.getMetrics(args.id)))
  );
}

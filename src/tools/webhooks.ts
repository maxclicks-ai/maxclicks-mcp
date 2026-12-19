import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import { idempotencyKeyField, pageInput, readOnlyAnnotations } from './shared.js';

const idField = z.string().describe('The webhook id.');
const urlField = z.string().url().describe('The URL the webhook posts to.');

const triggerField = z
  .enum([
    'contact upserted',
    'contact deleted',
    'object upserted',
    'object deleted',
    'event fired',
    'email event',
  ])
  .describe('What makes the webhook post.');

const emailEventTypesField = z
  .array(
    z.enum([
      'scheduled',
      'sending failed',
      'sent',
      'rejected',
      'unsubscribed',
      'bounced',
      'complained',
      'delivered',
      'opened',
      'clicked',
      'delivery delayed',
    ])
  )
  .describe(
    'The email events to post. Required, and not empty, only when the trigger is "email event".'
  );

const conditionField = z
  .union([
    z.object({ type: z.literal('none') }),
    z.object({ type: z.literal('segment'), segmentId: z.string() }),
    z.object({
      type: z.literal('custom filter'),
      requirements: z.string().describe('A plain-language description of the filter.'),
    }),
  ])
  .describe(
    'Which records the webhook posts for. Defaults to { type: "none" }. A "custom filter" is generated with a model from `requirements` and uses AI credits.'
  );

const webhookInput = z.object({ id: idField });
const createWebhookInput = z.object({
  url: urlField,
  trigger: triggerField,
  emailEventTypes: emailEventTypesField.optional(),
  schemaId: z
    .string()
    .nullable()
    .optional()
    .describe('The schema id or slug. Required for every trigger except "email event".'),
  condition: conditionField.optional(),
  idempotencyKey: idempotencyKeyField,
});
const updateWebhookInput = z.object({
  id: idField,
  url: urlField.optional(),
  emailEventTypes: emailEventTypesField.optional(),
  condition: conditionField.optional(),
  status: z.enum(['live', 'paused']).optional().describe('live posts; paused does not.'),
  idempotencyKey: idempotencyKeyField,
});
const webhookActionInput = z.object({ id: idField, idempotencyKey: idempotencyKeyField });

export function registerWebhookTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_webhooks',
    {
      title: 'List webhooks',
      description: "List the workspace's outgoing webhooks, newest first.",
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().webhooks.list(args)))
  );

  server.registerTool(
    'get_webhook',
    {
      title: 'Get webhook',
      description: 'Get a webhook by id.',
      inputSchema: webhookInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().webhooks.get(args.id)))
  );

  server.registerTool(
    'create_webhook',
    {
      title: 'Create webhook',
      description:
        'Create an outgoing webhook that posts workspace data to `url` when its trigger fires. The result includes the signing secret, which is shown only on create and rotate.',
      inputSchema: createWebhookInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (args) => {
      const { idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().webhooks.create(parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'update_webhook',
    {
      title: 'Update webhook',
      description:
        "Update a webhook's url, email event types, condition or status. Its trigger and schema cannot change. Starting a webhook (status live), or changing a live webhook's url, email event types or condition takes effect immediately.",
      inputSchema: updateWebhookInput,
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
        client().webhooks.update(id, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'delete_webhook',
    {
      title: 'Delete webhook',
      description: 'Delete a webhook permanently.',
      inputSchema: webhookActionInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().webhooks.delete(args.id, { idempotencyKey })
      )
  );

  server.registerTool(
    'rotate_webhook_secret',
    {
      title: 'Rotate webhook secret',
      description: "Replace a webhook's signing secret. The old secret stops verifying at once.",
      inputSchema: webhookActionInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().webhooks.rotateSecret(args.id, { idempotencyKey })
      )
  );
}

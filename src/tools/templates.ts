import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import { idempotencyKeyField, pageInput, readOnlyAnnotations } from './shared.js';

const getTemplateInput = z.object({ id: z.string().describe('The template id.') });
const sendTemplateInput = z.object({
  templateId: z.string().describe('The template id.'),
  data: z
    .record(z.unknown())
    .describe("The template's data, keyed by its data-representation properties."),
  idempotencyKey: idempotencyKeyField,
});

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
        'Get a template by id, with its content, sender, recipient path and expected data representation.',
      inputSchema: getTemplateInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().templates.get(args.id)))
  );

  server.registerTool(
    'send_template',
    {
      title: 'Send template',
      description:
        'Send a stored template now. The email reaches a real person and cannot be recalled. `data` is keyed by the template\'s expected data representation (for example a `contact`). A contact created through `data` starts unsubscribed, and a marketing template is refused for an unsubscribed recipient (`recipient_not_subscribed`); to subscribe the contact in the same call, give it `subscriptions: ["email"]` with `consent.source`. The send is synchronous.',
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

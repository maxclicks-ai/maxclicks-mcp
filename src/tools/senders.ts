import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { pageResult, runIdempotentTool, runTool } from './helpers.js';
import { idempotencyKeyField, pageInput, readOnlyAnnotations } from './shared.js';

const createSenderInput = z.object({
  name: z.string().min(1).describe('The display name recipients see.'),
  code: z.string().min(1).describe('The local part of the address, before the @ (hello, news).'),
  domainId: z.string().describe('A domain of the workspace (list_domains).'),
  description: z.string().nullable().optional().describe('An internal description.'),
  idempotencyKey: idempotencyKeyField,
});

export function registerSenderTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_senders',
    {
      title: 'List senders',
      description: "List the workspace's saved sender profiles.",
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().senders.list(args)))
  );

  server.registerTool(
    'create_sender',
    {
      title: 'Create sender',
      description:
        "Create a saved sender profile, code@domain with a display name, on one of the workspace's domains. The domain need not be verified yet, but nothing is sent from it until it is. The first sender on the default domain becomes the default sender. A sender with the same address answers duplicate_sender.",
      inputSchema: createSenderInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().senders.create(parameters, { idempotencyKey })
      );
    }
  );
}

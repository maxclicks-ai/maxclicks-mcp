import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runTool } from './helpers.js';
import { adminPermissionSentence, pageInput, readOnlyAnnotations } from './shared.js';

const apiKeyIdField = z.string().describe('The API key or connected app id.');
const scopeField = z.enum(['read', 'write', 'admin']);

const apiKeyInput = z.object({ id: apiKeyIdField });
const updateApiKeyInput = z.object({
  id: apiKeyIdField,
  name: z.string().nullable().optional().describe('A new name for the key.'),
  scopes: z
    .array(scopeField)
    .min(1)
    .optional()
    .describe('The scopes to keep, read included: no more than the key holds now.'),
  expiresAt: z
    .string()
    .optional()
    .describe('An earlier expiry (ISO 8601), no later than the current one.'),
  limits: z
    .object({
      dailyAiSpendCapCredits: z
        .number()
        .min(0)
        .optional()
        .describe('A lower daily AI spend cap, in credits.'),
      dailySendCap: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('A lower daily send cap, in envelope recipients.'),
    })
    .optional()
    .describe(
      "Lower daily caps. Raising a cap is refused (api_key_widening_requires_app), and a key created by a key shares its root key's caps (api_key_limits_shared)."
    ),
});

export function registerApiKeyTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_api_keys',
    {
      title: 'List API keys',
      description: `List the workspace's API keys and connected apps of every member, newest first, with each one's owner, kind, scopes, expiry, last use, daily caps (\`limits\`) and today's use of them (\`usage\`); never a secret. ${adminPermissionSentence}`,
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().apiKeys.list(args)))
  );

  server.registerTool(
    'get_api_key',
    {
      title: 'Get API key',
      description: `Get one API key or connected app by id: owner, kind, scopes, expiry, last use, daily caps and today's use and, for a connected app, the app (whose name it chose itself). ${adminPermissionSentence}`,
      inputSchema: apiKeyInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().apiKeys.get(args.id)))
  );

  server.registerTool(
    'update_api_key',
    {
      title: 'Narrow API key',
      description: `Narrow an API key: rename it, remove scopes, bring its expiry forward or lower its daily caps (\`limits\`). It only narrows: adding a scope, moving the expiry later or raising a cap is refused with api_key_widening_requires_app, because an Admin widens a key and raises its caps in the app, confirmed with a passkey. To create a key, ask the user to create one in the app: no tool creates keys. ${adminPermissionSentence}`,
      inputSchema: updateApiKeyInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, ...parameters } = args;
      return runTool(async () => jsonResult(await client().apiKeys.update(id, parameters)));
    }
  );

  server.registerTool(
    'revoke_api_key',
    {
      title: 'Revoke API key',
      description: `Revoke an API key or connected app at once, together with every key it created. It cannot be undone; confirm with the user first. ${adminPermissionSentence}`,
      inputSchema: apiKeyInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => runTool(async () => jsonResult(await client().apiKeys.revoke(args.id)))
  );
}

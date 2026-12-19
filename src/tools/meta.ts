import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, runTool } from './helpers.js';
import { readOnlyAnnotations } from './shared.js';

const whoamiInput = z.object({});

export function registerMetaTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'whoami',
    {
      title: 'Who am I',
      description:
        "Identify the calling API key or OAuth connection: the key with its kind, its scopes (read, write, admin), when it expires, when it was last used and its daily caps with today's use (`apiKey.limits`: AI spend in credits and sends in recipients, reset at 00:00 UTC), its owner, the workspace it acts in (`space`, with `defaultHoldout`: the holdout share every new marketing broadcast starts with, which only a workspace Admin sets, in the app, and no tool writes) and the owner's role there. For an OAuth connection it also returns `oauth`: the app's client id, the resource the token was issued for, the granted scopes and the token's expiry. Call it to confirm the workspace and what this connection may do before a write.",
      inputSchema: whoamiInput,
      annotations: readOnlyAnnotations,
    },
    () => runTool(async () => jsonResult(await client().me()))
  );
}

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
        "Identify the calling API key or OAuth connection: the key, its owner, the workspace it acts in (`space`) and the owner's role there. For an OAuth connection it also returns `oauth`: the app's client id, the resource the token was issued for and the granted scopes (read, write, admin). Call it to confirm the workspace before a write.",
      inputSchema: whoamiInput,
      annotations: readOnlyAnnotations,
    },
    () => runTool(async () => jsonResult(await client().me()))
  );
}

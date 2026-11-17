import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { pageResult, runTool } from './helpers.js';
import { pageInput, readOnlyAnnotations } from './shared.js';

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
}

import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runTool } from './helpers.js';
import { pageInput, readOnlyAnnotations } from './shared.js';

const topicInput = z.object({ id: z.string().describe('The topic id.') });

export function registerTopicTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_topics',
    {
      title: 'List topics',
      description: "List the workspace's communication topics.",
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().topics.list(args)))
  );

  server.registerTool(
    'get_topic',
    {
      title: 'Get topic',
      description: 'Get a communication topic by id.',
      inputSchema: topicInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().topics.get(args.id)))
  );
}

import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import { idempotencyKeyField, pageInput, readOnlyAnnotations } from './shared.js';

const topicInput = z.object({ id: z.string().describe('The topic id.') });
const createTopicInput = z.object({
  name: z.string().min(1).describe('The name contacts see on their preferences page.'),
  description: z
    .string()
    .nullable()
    .optional()
    .describe('What the topic sends, shown to contacts.'),
  color: z
    .enum([
      'red',
      'orange',
      'amber',
      'yellow',
      'lime',
      'green',
      'emerald',
      'teal',
      'cyan',
      'sky',
      'blue',
      'indigo',
      'violet',
      'purple',
      'fuchsia',
      'pink',
      'rose',
      'zinc',
    ])
    .optional()
    .describe('The badge color (default zinc).'),
  private: z
    .boolean()
    .optional()
    .describe(
      "A private topic appears on a contact's preferences page only when the contact was given access (default false)."
    ),
  idempotencyKey: idempotencyKeyField,
});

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

  server.registerTool(
    'create_topic',
    {
      title: 'Create topic',
      description:
        'Create an email communication topic that marketing email is sent under and contacts subscribe to. A name the workspace already has answers topic_name_conflict.',
      inputSchema: createTopicInput,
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
        client().topics.create(parameters, { idempotencyKey })
      );
    }
  );
}

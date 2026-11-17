import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runTool } from './helpers.js';
import { limitField, offsetField, readOnlyAnnotations, schemaField } from './shared.js';

const listSchemasInput = z.object({
  type: z
    .array(z.enum(['contact', 'object', 'event']))
    .optional()
    .describe('Only schemas of these types.'),
  limit: limitField,
  offset: offsetField,
});

const getSchemaInput = z.object({ schema: schemaField });

export function registerSchemaTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_schemas',
    {
      title: 'List schemas',
      description:
        "List the workspace's schemas (contact, object and event) with their ids, slugs, types and attribute counts. Every record and event belongs to a schema, so start here to learn the data model.",
      inputSchema: listSchemasInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().schemas.list(args)))
  );

  server.registerTool(
    'get_schema',
    {
      title: 'Get schema',
      description: 'Get one schema by id or slug.',
      inputSchema: getSchemaInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().schemas.get(args.schema)))
  );
}

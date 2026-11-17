import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { pageResult, runTool } from './helpers.js';
import { limitField, offsetField, readOnlyAnnotations, schemaField } from './shared.js';

const listAttributesInput = z.object({
  schema: schemaField,
  limit: limitField,
  offset: offsetField,
});

export function registerAttributeTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_attributes',
    {
      title: 'List attributes',
      description:
        "List a schema's attributes, base and custom, to learn which keys its records or events accept. This API does not create attributes: if one you need is missing, ask the user to add it in the maxclicks app.",
      inputSchema: listAttributesInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().attributes.list(args.schema, args)))
  );
}

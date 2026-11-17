import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  idempotencyKeyField,
  limitField,
  offsetField,
  pageInput,
  readOnlyAnnotations,
} from './shared.js';

const idField = z.string().describe('The segment id.');

const segmentInput = z.object({ id: idField });
const createSegmentInput = z.object({
  name: z.string().describe('The segment name, unique in the workspace.'),
  description: z
    .string()
    .nullable()
    .optional()
    .describe('A description for people. Null clears it.'),
  contactSchema: z.string().describe('The id or slug of the contact schema the segment filters.'),
  requirements: z
    .string()
    .describe('A plain-language description of the contacts the segment should match.'),
  idempotencyKey: idempotencyKeyField,
});
const deleteSegmentInput = z.object({ id: idField, idempotencyKey: idempotencyKeyField });
const segmentContactsInput = z.object({ id: idField, limit: limitField, offset: offsetField });

export function registerSegmentTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_segments',
    {
      title: 'List segments',
      description: "List the workspace's segments (saved contact filters), newest first.",
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().segments.list(args)))
  );

  server.registerTool(
    'get_segment',
    {
      title: 'Get segment',
      description: 'Get a segment by id.',
      inputSchema: segmentInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().segments.get(args.id)))
  );

  server.registerTool(
    'create_segment',
    {
      title: 'Create segment',
      description:
        'Create a segment from a plain-language description of the contacts it should match. A model generates the filter, which is slow and uses AI credits; the result includes the live `matchingCount`. The generated filter expression is never returned.',
      inputSchema: createSegmentInput,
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
        client().segments.create(parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'delete_segment',
    {
      title: 'Delete segment',
      description:
        'Delete a segment permanently. Refused while it is used as an audience, a trigger or a condition, or referenced by another entity.',
      inputSchema: deleteSegmentInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().segments.delete(args.id, { idempotencyKey })
      )
  );

  server.registerTool(
    'count_segment',
    {
      title: 'Count segment contacts',
      description:
        "Count the contacts a segment matches now, with its contact schema's total contact count.",
      inputSchema: segmentInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().segments.count(args.id)))
  );

  server.registerTool(
    'list_segment_contacts',
    {
      title: 'List segment contacts',
      description:
        'List the contacts a segment matches now, one page at a time. The API caps `limit` at 100 here.',
      inputSchema: segmentContactsInput,
      annotations: readOnlyAnnotations,
    },
    (args) => {
      const { id, ...parameters } = args;
      return runTool(async () => pageResult(await client().segments.listContacts(id, parameters)));
    }
  );
}

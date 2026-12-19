import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  aiSpendCapSentence,
  cursorField,
  idempotencyKeyField,
  limitField,
  offsetField,
  pageInput,
  paginationField,
  readOnlyAnnotations,
} from './shared.js';

const idField = z.string().describe('The segment id.');

const proposalField = z
  .string()
  .min(1)
  .describe(
    'The opaque `proposal` preview_segment returned, passed back unchanged within 30 minutes. It commits exactly the previewed condition, with no AI call.'
  );

const segmentInput = z.object({ id: idField });
const createSegmentInput = z.object({
  name: z.string().describe('The segment name, unique in the workspace.'),
  description: z
    .string()
    .nullable()
    .optional()
    .describe('A description for people. Null clears it.'),
  contactSchema: z.string().describe('The id or slug of the contact schema the segment filters.'),
  proposal: proposalField
    .optional()
    .describe(
      'The proposal preview_segment returned for a new segment. Send exactly one of proposal and requirements.'
    ),
  requirements: z
    .string()
    .optional()
    .describe(
      'A plain-language description of the contacts the segment should match, generated in this call. Prefer preview_segment, then proposal.'
    ),
  idempotencyKey: idempotencyKeyField,
});
const previewSegmentInput = z.object({
  requirements: z
    .string()
    .min(1)
    .describe('A plain-language description of the contacts the segment should match.'),
  contactSchema: z
    .string()
    .optional()
    .describe('For a new segment: the id or slug of the contact schema it filters.'),
  segmentId: z
    .string()
    .optional()
    .describe('For a change to an existing segment: its id, instead of contactSchema.'),
  name: z
    .string()
    .nullable()
    .optional()
    .describe('The intended name, which helps the model. Not saved.'),
  description: z
    .string()
    .nullable()
    .optional()
    .describe('The intended description, which helps the model. Not saved.'),
});
const updateSegmentInput = z.object({
  id: idField,
  name: z.string().optional().describe('A new name, unique in the workspace.'),
  description: z.string().nullable().optional().describe('A new description. Null clears it.'),
  proposal: proposalField
    .optional()
    .describe(
      "The proposal preview_segment returned with this segment's id as segmentId. Send at most one of proposal and requirements."
    ),
  requirements: z
    .string()
    .optional()
    .describe(
      'New plain-language criteria, generated in this call. Prefer preview_segment, then proposal.'
    ),
  idempotencyKey: idempotencyKeyField,
});
const deleteSegmentInput = z.object({ id: idField, idempotencyKey: idempotencyKeyField });
const segmentContactsInput = z.object({
  id: idField,
  pagination: paginationField,
  cursor: cursorField,
  limit: limitField,
  offset: offsetField,
});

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
    'preview_segment',
    {
      title: 'Preview segment',
      description: `Generate a segment condition from a plain-language description and show what it would match, saving nothing: the readable condition, the live \`matchingCount\`, up to 10 matching contact ids and an opaque \`proposal\`. Show the user the count and the condition, then pass the proposal to create_segment, or to update_segment for \`segmentId\`, to commit exactly that. The generated expression is never returned. ${aiSpendCapSentence}`,
      inputSchema: previewSegmentInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(async () => {
        if ((args.contactSchema === undefined) === (args.segmentId === undefined))
          throw new Error(
            'Send exactly one of contactSchema (a new segment) and segmentId (a change to one).'
          );
        return jsonResult(await client().segments.preview(args));
      })
  );

  server.registerTool(
    'create_segment',
    {
      title: 'Create segment',
      description: `Create a segment. With a \`proposal\` from preview_segment it saves exactly the previewed condition, with no AI call. With \`requirements\` a model generates the filter in this call, which is slow. The result includes the live \`matchingCount\`. The generated filter expression is never returned. ${aiSpendCapSentence}`,
      inputSchema: createSegmentInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { idempotencyKey: providedKey, proposal, requirements, ...parameters } = args;
      return runIdempotentTool(providedKey, async (idempotencyKey) => {
        if ((proposal === undefined) === (requirements === undefined))
          throw new Error('Send exactly one of proposal and requirements.');
        return client().segments.create(
          proposal === undefined
            ? { ...parameters, requirements: requirements! }
            : { ...parameters, proposal },
          { idempotencyKey }
        );
      });
    }
  );

  server.registerTool(
    'update_segment',
    {
      title: 'Update segment',
      description: `Rename a segment, change its description, or change its condition with a \`proposal\` that preview_segment returned for it (or new \`requirements\`). A new condition changes who the segment matches everywhere it is used, so show the user the previewed count first. A condition change is refused with segment_in_use while a broadcast, a workflow or a webhook uses the segment or an expression references it (\`error.issues\` lists each use); a rename still works. segment_changed means the segment changed after the preview: preview it again. ${aiSpendCapSentence}`,
      inputSchema: updateSegmentInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, async (idempotencyKey) => {
        if (parameters.proposal !== undefined && parameters.requirements !== undefined)
          throw new Error('Send at most one of proposal and requirements.');
        return client().segments.update(id, parameters, { idempotencyKey });
      });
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
        'List the contacts a segment matches now, newest first, one page at a time. The API caps `limit` at 100 here. Offset pages stop at 10,000 rows: to read more, set `pagination` to `cursor`, then pass each `pagination.nextCursor` as `cursor`.',
      inputSchema: segmentContactsInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () => {
        const { id, pagination, cursor, limit, offset } = args;
        if (pagination === 'offset' && cursor !== undefined)
          throw new Error(
            'A cursor continues cursor paging. Leave pagination out, or set it to "cursor", when you pass a cursor.'
          );
        if (pagination === 'cursor' || cursor !== undefined)
          return pageResult(
            await client().segments.listContacts(id, { pagination: 'cursor', cursor, limit })
          );
        return pageResult(await client().segments.listContacts(id, { limit, offset }));
      })
  );
}

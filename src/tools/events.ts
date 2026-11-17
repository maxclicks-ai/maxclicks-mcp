import { z } from 'zod';
import type { EventInput, Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runTool } from './helpers.js';
import { limitField, readOnlyAnnotations, schemaField } from './shared.js';

const eventInputField = z
  .record(z.unknown())
  .describe(
    'The event payload, flat: optional `eventId` (your occurrence id; reuse it with identical input to retry safely), `occurredAt` (ISO date-time), `contactId` or `objectId` (the subject), plus any custom attribute keys defined on the event schema.'
  );

const fireEventInput = z.object({ schema: schemaField, input: eventInputField });
const eventStatusInput = z.object({
  schema: schemaField,
  id: z.string().describe('The event `id` from the fire receipt.'),
});
const fireEventsBatchInput = z.object({
  schema: schemaField,
  events: z
    .array(z.record(z.unknown()))
    .min(1)
    .max(500)
    .describe('1 to 500 event payloads, each shaped like fire_event `input`.'),
  onError: z
    .enum(['continue', 'abort'])
    .optional()
    .describe('continue (default) fires every valid item; abort stops at the first invalid item.'),
});
const listEventsInput = z.object({
  schema: schemaField,
  from: z
    .string()
    .optional()
    .describe('Start of the time range (ISO 8601). Defaults to 7 days before `to`.'),
  to: z.string().optional().describe('End of the time range (ISO 8601). Defaults to now.'),
  cursor: z
    .string()
    .optional()
    .describe("The opaque cursor from the previous page's `pagination.nextCursor`."),
  limit: limitField,
});

export function registerEventTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'fire_event',
    {
      title: 'Fire event',
      description:
        'Fire one event of an event schema; events can start workflows. Acceptance is durable but is not readiness: the receipt carries the event `id` and `readinessAtAcceptance`. Read get_event_status with that `id` to learn when the event is ready.',
      inputSchema: fireEventInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (args) =>
      runTool(async () =>
        jsonResult(await client().events.fire(args.schema, args.input as EventInput))
      )
  );

  server.registerTool(
    'get_event_status',
    {
      title: 'Get event status',
      description:
        "Read an accepted event's readiness by the `id` from its fire receipt: pending, ready, failed or outcome_unknown. failed and outcome_unknown are final for that occurrence.",
      inputSchema: eventStatusInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().events.status(args.schema, args.id)))
  );

  server.registerTool(
    'fire_events_batch',
    {
      title: 'Fire events (batch)',
      description:
        "Fire 1 to 500 events of one schema in one call; events can start workflows. Returns a result per item and a summary. Reusing an item's `eventId` with identical input replays its original receipt.",
      inputSchema: fireEventsBatchInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (args) =>
      runTool(async () =>
        jsonResult(
          await client().events.fireBatch(args.schema, args.events as EventInput[], {
            onError: args.onError,
          })
        )
      )
  );

  server.registerTool(
    'list_events',
    {
      title: 'List events',
      description:
        "Read an event schema's history, newest first. Cursor-paginated: pass `pagination.nextCursor` as `cursor` for the next page.",
      inputSchema: listEventsInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().events.list(args)))
  );
}

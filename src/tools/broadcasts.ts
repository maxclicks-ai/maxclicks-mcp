import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  aiModelField,
  aiSpendCapSentence,
  aiThinkingField,
  conversionField,
  convertRichToRawField,
  emailContentField,
  holdoutField,
  idempotencyKeyField,
  ifContentRevisionField,
  judgeField,
  liftSentence,
  sendCapSentence,
  limitField,
  offsetField,
  pageInput,
  previewSampleField,
  readOnlyAnnotations,
  sampleDataField,
  secondaryRecipientsSentence,
  templateFromField,
  transactionalField,
  transactionalSentence,
} from './shared.js';

const idField = z.string().describe('The broadcast id.');

const audienceField = z
  .union([
    z.object({ type: z.literal('all') }),
    z.object({ type: z.literal('segment'), segmentId: z.string().describe('The segment id.') }),
  ])
  .describe(
    'The audience: `all` targets every contact in the schema, `segment` one segment. A `custom filter` audience is generated only in the maxclicks app and cannot be set here.'
  );

const createBroadcastInput = z.object({
  name: z.string().nullable().optional().describe('The broadcast name.'),
  description: z.string().nullable().optional().describe('An internal description.'),
  contactSchema: z.string().describe('The contact schema id or slug the audience belongs to.'),
  audience: audienceField,
  email: z
    .union([
      z
        .object({
          transactional: transactionalField,
          communicationTopicId: z
            .string()
            .nullable()
            .optional()
            .describe('The topic of a marketing email (list_topics).'),
          from: templateFromField.optional(),
          content: emailContentField,
          sampleData: sampleDataField,
          aiModel: aiModelField,
          aiThinking: aiThinkingField,
        })
        .describe('The email, written here.'),
      z
        .object({
          fromTemplateId: z
            .string()
            .describe(
              "Copy this template's email whole: content, sender, CC, BCC, reply-to, transactional, topic and AI settings. Its data must be one contact of the broadcast's schema."
            ),
        })
        .describe('The email, copied from a template.'),
    ])
    .describe('The email: written here, or copied whole from a template with fromTemplateId.'),
  idempotencyKey: idempotencyKeyField,
});
const updateBroadcastEmailInput = z.object({
  id: idField,
  ifContentRevision: ifContentRevisionField,
  convertRichToRaw: convertRichToRawField,
  transactional: transactionalField.optional(),
  communicationTopicId: z.string().nullable().optional().describe('A new topic, or null for none.'),
  from: templateFromField.optional(),
  content: emailContentField.optional(),
  sampleData: sampleDataField,
  aiModel: aiModelField,
  aiThinking: aiThinkingField,
  idempotencyKey: idempotencyKeyField,
});
const previewBroadcastInput = z.object({
  id: idField,
  samples: z
    .array(previewSampleField)
    .max(3)
    .optional()
    .describe(
      'Up to 3 samples to render; omit it to render up to 3 contacts picked from the audience.'
    ),
  judge: judgeField,
});

const broadcastInput = z.object({ id: idField });
const updateBroadcastInput = z.object({
  id: idField,
  name: z.string().nullable().optional().describe('The broadcast name.'),
  description: z.string().nullable().optional().describe('An internal description.'),
  audience: audienceField.optional(),
  scheduledFor: z
    .string()
    .nullable()
    .optional()
    .describe('ISO 8601 time to send at. Null or omitted leaves the broadcast unscheduled.'),
  holdout: holdoutField.optional(),
  conversion: conversionField.optional(),
  idempotencyKey: idempotencyKeyField,
});
const sendBroadcastInput = z.object({
  id: idField,
  scheduledFor: z.string().optional().describe('ISO 8601 time to send at. Omit it to send now.'),
  idempotencyKey: idempotencyKeyField,
});
const stopBroadcastInput = z.object({ id: idField, idempotencyKey: idempotencyKeyField });
const broadcastRunsInput = z.object({ id: idField, limit: limitField, offset: offsetField });

export function registerBroadcastTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_broadcasts',
    {
      title: 'List broadcasts',
      description: "List the workspace's broadcasts, newest first.",
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().broadcasts.list(args)))
  );

  server.registerTool(
    'get_broadcast',
    {
      title: 'Get broadcast',
      description: 'Get a broadcast by id.',
      inputSchema: broadcastInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().broadcasts.get(args.id)))
  );

  server.registerTool(
    'create_broadcast',
    {
      title: 'Create broadcast',
      description: [
        "Create a draft broadcast with its email: a contact schema, an audience (all of it, or one of its segments) and an email written here or copied whole from a template with fromTemplateId. It schedules nothing: preview it with preview_broadcast, then send it with send_broadcast when requested.",
        `transactional: ${transactionalSentence}`,
        secondaryRecipientsSentence,
        "sampleData must be made up, never a real person's data (sample_data_not_synthetic). Without it the sample is generated.",
        aiSpendCapSentence,
      ].join(' '),
      inputSchema: createBroadcastInput,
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
        client().broadcasts.create(parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'get_broadcast_email',
    {
      title: 'Get broadcast email',
      description:
        "Get a broadcast's email: its raw MJML or HTML content (a rich-editor email is shown converted, with editor rich), sender, topic, transactional, contentRevision (pass it as ifContentRevision to update_broadcast_email), readiness, and the CC, BCC and reply-to addresses a member set.",
      inputSchema: broadcastInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().broadcasts.getEmail(args.id)))
  );

  server.registerTool(
    'update_broadcast_email',
    {
      title: 'Update broadcast email',
      description: [
        "Change a broadcast's email before it sends, under update_template's rules: complete content, ifContentRevision for a change a send carries (template_changed when stale), and convertRichToRaw, which cannot be undone, for raw content over a rich-editor email. A scheduled broadcast answers broadcast_armed: stop it with stop_broadcast, edit, then send it again. One that started sending answers broadcast_already_sending.",
        `transactional: ${transactionalSentence}`,
        secondaryRecipientsSentence,
        aiSpendCapSentence,
      ].join(' '),
      inputSchema: updateBroadcastEmailInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().broadcasts.updateEmail(id, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'preview_broadcast',
    {
      title: 'Preview broadcast',
      description: [
        "See what sending a broadcast would do, writing nothing: up to 3 rendered samples (picked from the audience when none are given), how many contacts it would reach and how many it would not by reason (unsubscribed, not in the topic, suppressed, including suppressed CC and BCC copies), exact up to 50,000 contacts and estimated above, with up to 10 blocked contact ids and never an address, the cost estimate, and whether it fits this connection's daily caps (a forecast, never a refusal). Show the user the counts and estimated cost before send_broadcast.",
        'It is not read-only: with judge, or for content with an Adaptyle prompt, it uses AI credits. ' +
          aiSpendCapSentence,
      ].join(' '),
      inputSchema: previewBroadcastInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, ...parameters } = args;
      return runTool(async () => jsonResult(await client().broadcasts.preview(id, parameters)));
    }
  );

  server.registerTool(
    'estimate_broadcast_cost',
    {
      title: 'Estimate broadcast cost',
      description:
        "Compute what sending a broadcast would cost and need, rendering nothing and spending no credit: no model runs. It measures the email from the template's stored sample data and never reads a contact's record (without sample data the content counts as recipient-dependent, reason template_sample_data_missing). Renders are counted from the audience's matched contacts as a maximum, because eligibility, the holdout and a pilot stop only lower it, and email overage in envelope recipients as preview_broadcast counts them. cost.pricing names the pricing mode: under cost plus each AI generation is billed at its cost times costMultiplier, so a broadcast that renders per recipient has no bound and cost.maximumTotalCredits is null; under a flat render price it bounds the send and pricing.price is the price per render. totalCredits is set only when every part is exact. A warming domain's ramp days are in timing.reasons. broadcast_audience_pending means the app has not finished the audience filter. get_pricing reads the price list.",
      inputSchema: broadcastInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().broadcasts.estimate(args.id)))
  );

  server.registerTool(
    'delete_broadcast',
    {
      title: 'Delete broadcast',
      description:
        'Delete a draft broadcast that was never prepared for sending, with its email. It removes only such a draft: a scheduled broadcast answers broadcast_armed (stop it first with stop_broadcast), a started one broadcast_already_sent, and a campaign prepared for sending answers broadcast_prepared, because deleting it erases recipient data: a member deletes a prepared campaign in the app.',
      inputSchema: broadcastInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => runTool(async () => jsonResult(await client().broadcasts.delete(args.id)))
  );

  server.registerTool(
    'update_broadcast',
    {
      title: 'Update broadcast',
      description:
        "Update a broadcast's name, description, audience, schedule or measurement plan; its email is changed with update_broadcast_email. Refused once sending has started. An explicit null clears a nullable field. Changing an armed broadcast's audience or schedule arms it again. A broadcast whose send failed answers broadcast_failed to a schedule or audience change: send it again with send_broadcast. Re-arming checks the connection's daily caps like send_broadcast. holdout and conversion set how it measures its lift (get_broadcast_lift): a share of the eligible recipients held out and sent nothing, and the native event the two groups are compared on; nobody is held out until both are set. A transactional email or a collected event answers invalid_broadcast. A new marketing broadcast may already carry the workspace's default share (whoami's space.defaultHoldout), which holds nobody out until a conversion is set.",
      inputSchema: updateBroadcastInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().broadcasts.update(id, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'send_broadcast',
    {
      title: 'Send broadcast',
      description: [
        "Send a broadcast now, or at `scheduledFor`. It emails every contact in its audience (and every CC and BCC address its email copies), and sent email cannot be recalled. Use the same idempotencyKey and inputs for retries. Check delivery separately.",
        sendCapSentence,
        'A broadcast whose AI estimate exceeds what is left of the AI spend cap answers api_key_ai_spend_cap_reached the same way, and one this connection armed is checked against both caps again when it starts. It also sends again a broadcast whose send failed before it started. Sending is asynchronous: follow it with get_broadcast, list_broadcast_runs and get_broadcast_metrics, and stop it with stop_broadcast.',
      ].join(' '),
      inputSchema: sendBroadcastInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (args) => {
      const { id, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().broadcasts.send(id, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'stop_broadcast',
    {
      title: 'Stop broadcast',
      description:
        "Stop a broadcast: a send that has started sends nothing more (emails already handed to the provider stay sent), and an armed broadcast that has not started is cancelled and its schedule cleared. Stopping a stopped broadcast changes nothing; a draft answers broadcast_not_armed and a finished send broadcast_already_finished. Use send_broadcast to restart a stopped broadcast only when requested. A quality pause is resolved in the app.",
      inputSchema: stopBroadcastInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().broadcasts.stop(args.id, { idempotencyKey })
      )
  );

  server.registerTool(
    'list_broadcast_runs',
    {
      title: 'List broadcast runs',
      description:
        'List a broadcast\'s runs, one reduced record per recipient contact. A person retries failed recipients in the app ("Retry recipients"), and no tool retries them: tell the user which recipients failed and why.',
      inputSchema: broadcastRunsInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () =>
        pageResult(
          await client().broadcasts.listRuns(args.id, { limit: args.limit, offset: args.offset })
        )
      )
  );

  server.registerTool(
    'get_broadcast_lift',
    {
      title: 'Get broadcast lift',
      description: [
        'Measure a broadcast against its holdout: each group (treatment, sent the email; holdout, sent nothing) with how many fired the conversion event within the window, its rate and 95% interval, the absolute and relative lift with their intervals, a p-value and `summary`. Before sending starts, `planning` projects the audience, how many would be held out and the smallest absolute lift the test could detect. The window starts at the first accepted send and ends windowHours after the last; a final result is frozen and never changes.',
        liftSentence,
      ].join(' '),
      inputSchema: broadcastInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().broadcasts.getLift(args.id)))
  );

  server.registerTool(
    'get_broadcast_metrics',
    {
      title: 'Get broadcast metrics',
      description: "Get a broadcast's aggregated email metrics.",
      inputSchema: broadcastInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().broadcasts.getMetrics(args.id)))
  );
}

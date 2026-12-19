import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import {
  aiModelField,
  aiSpendCapSentence,
  aiThinkingField,
  convertRichToRawField,
  emailContentField,
  idempotencyKeyField,
  ifContentRevisionField,
  judgeField,
  liftSentence,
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

const idField = z.string().describe('The workflow id.');
const stepIdField = z.string().describe('The draft step id, as get_workflow_draft lists it.');

const workflowStepTypeField = z
  .enum([
    'scheduled timestamp',
    'record upserted',
    'record deleted',
    'event fired',
    'email event',
    'calculated attribute threshold',
    'incoming webhook',
    'find records',
    'set value',
    'query',
    'ai',
    'for each',
    'if else',
    'switch',
    'delay',
    'upsert records',
    'delete records',
    'fire event',
    'http request',
    'send email',
    'note',
  ])
  .describe(
    'What the step does. Triggers start a run (incoming webhook, record upserted or deleted, event fired, email event, scheduled timestamp, calculated attribute threshold); enhancers add data (find records, set value, query, ai, for each); controllers route (if else, switch, delay); actions act (upsert records, delete records, fire event, http request, send email); a note annotates.'
  );

const createWorkflowInput = z.object({
  name: z.string().min(1).describe('The workflow name.'),
  description: z.string().nullable().optional().describe('What the workflow is for.'),
  idempotencyKey: idempotencyKeyField,
});
const addWorkflowStepInput = z.object({
  id: idField,
  type: workflowStepTypeField,
  incomingLink: z
    .object({
      stepId: z.string().describe('The step to link from.'),
      slotKey: z
        .string()
        .describe("One of that step's slot keys, as get_workflow_draft lists them."),
    })
    .nullable()
    .optional()
    .describe('The step and slot that lead to the new step; omit it to add the step unlinked.'),
  idempotencyKey: idempotencyKeyField,
});
const workflowStepInput = z.object({ id: idField, stepId: stepIdField });
const refineWorkflowStepInput = z.object({
  id: idField,
  stepId: stepIdField,
  requirements: z
    .string()
    .min(1)
    .describe(
      "What the step should do, in plain words. For a send-email step it may also ask to hold out a share of contacts and measure a native event over a window, such as 'Hold out 20% and measure purchase over 7 days.'"
    ),
  expectations: z
    .string()
    .nullable()
    .optional()
    .describe('What a correct result looks like, which the refiner checks its work against.'),
});
const linkWorkflowStepsInput = z.object({
  id: idField,
  fromStepId: z.string().describe('The step the link leaves from.'),
  slotKey: z
    .string()
    .describe("One of the from step's slot keys, as get_workflow_draft lists them."),
  toStepId: z.string().describe('The step the link enters.'),
  idempotencyKey: idempotencyKeyField,
});
const unlinkWorkflowStepsInput = z.object({
  id: idField,
  linkId: z.string().describe('The link id, as get_workflow_draft lists it.'),
});
const updateWorkflowStepEmailInput = z.object({
  id: idField,
  stepId: stepIdField,
  ifContentRevision: ifContentRevisionField,
  convertRichToRaw: convertRichToRawField,
  transactional: transactionalField.optional(),
  communicationTopicId: z
    .string()
    .nullable()
    .optional()
    .describe('The topic of a marketing email (list_topics).'),
  from: templateFromField.optional(),
  content: emailContentField.optional(),
  sampleData: sampleDataField,
  aiModel: aiModelField,
  aiThinking: aiThinkingField,
  idempotencyKey: idempotencyKeyField,
});
const previewWorkflowStepEmailInput = z.object({
  id: idField,
  stepId: stepIdField,
  samples: z
    .array(previewSampleField)
    .min(1)
    .max(3)
    .describe(
      "1 to 3 samples: real contacts by contactId, or payloads keyed like the step's data."
    ),
  judge: judgeField,
});

const triggerWorkflowInput = z.object({
  reference: z.string().describe('The incoming-webhook step reference id.'),
  body: z.record(z.unknown()).optional().describe('The run input.'),
  idempotencyKey: idempotencyKeyField,
});
const workflowInput = z.object({ id: idField });
const workflowLiftInput = z.object({
  id: idField,
  versionId: z
    .string()
    .optional()
    .describe('A published version to read; omit it to read the published version.'),
});
const workflowActionInput = z.object({ id: idField, idempotencyKey: idempotencyKeyField });
const workflowRunsInput = z.object({ id: idField, limit: limitField, offset: offsetField });
const workflowRunInput = z.object({
  id: idField,
  runId: z.string().describe('The workflow run id.'),
  historyBefore: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      'Return only history entries below this index: the previous `nextHistoryBeforeIndex`.'
    ),
});

export function registerWorkflowTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'trigger_workflow',
    {
      title: 'Trigger workflow',
      description:
        'Start a workflow run through its incoming-webhook step. `body` is validated against the JSON schema configured on that step. A run can send email and call external services.',
      inputSchema: triggerWorkflowInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, async (idempotencyKey) => {
        await client().workflows.trigger(args.reference, args.body ?? {}, { idempotencyKey });
        return { reference: args.reference, triggered: true };
      })
  );

  server.registerTool(
    'get_workflow_lift',
    {
      title: 'Get workflow lift',
      description: [
        "Measure each send-email step with a holdout plan of the workflow's published version (or of versionId) against its holdout: for each step its id, label and lift, shaped as get_broadcast_lift's lift. Each contact's window starts when it reached the step, only closed windows count, and the numbers are read live, never frozen. At most 50 steps.",
        liftSentence,
      ].join(' '),
      inputSchema: workflowLiftInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () =>
        jsonResult(
          await client().workflows.getLift(
            args.id,
            args.versionId === undefined ? {} : { versionId: args.versionId }
          )
        )
      )
  );

  server.registerTool(
    'list_workflows',
    {
      title: 'List workflows',
      description: "List the workspace's workflows.",
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().workflows.list(args)))
  );

  server.registerTool(
    'get_workflow',
    {
      title: 'Get workflow',
      description: 'Get a workflow by id.',
      inputSchema: workflowInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().workflows.get(args.id)))
  );

  server.registerTool(
    'create_workflow',
    {
      title: 'Create workflow',
      description:
        "Create an empty draft workflow. Build it one step at a time: add_workflow_step, link_workflow_steps, refine_workflow_step to configure each step from requirements, update_workflow_step_email for a send-email step's email, and get_workflow_draft to read the draft and its issues. Then publish_workflow when requested. Building a whole workflow from one description is done with maxinja in the app.",
      inputSchema: createWorkflowInput,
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
        client().workflows.create(parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'get_workflow_draft',
    {
      title: 'Get workflow draft',
      description:
        "Read a workflow's draft: each step (id, type, label, requirements, description, slots, whether a send-email step has its email), each link, the issues that block a publish, whether it has unpublished changes (isDirty), the published version and whether it is paused. Generated expressions are never returned.",
      inputSchema: workflowInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().workflows.getDraft(args.id)))
  );

  server.registerTool(
    'add_workflow_step',
    {
      title: 'Add workflow step',
      description:
        "Add a step of a type to a workflow's draft, linked from incomingLink's step and slot when given; the server places it. A new step has no configuration: configure it with refine_workflow_step, and write a send-email step's email with update_workflow_step_email. A step of a published version answers workflow_draft_required. Retrying with the same idempotencyKey adds no second step.",
      inputSchema: addWorkflowStepInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().workflows.createStep(id, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'delete_workflow_step',
    {
      title: 'Delete workflow step',
      description:
        "Remove a step from a workflow's draft, with the links into and out of it. The published version keeps running unchanged until the next publish.",
      inputSchema: workflowStepInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(async () => jsonResult(await client().workflows.deleteStep(args.id, args.stepId)))
  );

  server.registerTool(
    'refine_workflow_step',
    {
      title: 'Refine workflow step',
      description: [
        "Configure a draft step from requirements: a model reads the workspace's schemas and the step's place in the workflow and rewrites the step's configuration (and a send-email step's email), as maxinja does in the app. A send-email step's requirements can also set a holdout (1% to 50% of its contacts held out of the email, each contact kept in one group from its first entry; a held-out contact continues the journey) and the conversion to measure (a native event schema and a window of 1 to 30 days); a collected event cannot be measured yet and a transactional email takes no holdout. get_workflow_draft shows the plan and get_workflow_lift reads the result once published. It takes up to a minute. It asks no person: report says what is missing, and refusals lists what it was not allowed to do, with nothing of it written: it never adds a CC or BCC address (secondary_recipients_not_allowed) and never turns a rich-editor email into raw content (rich_content_conversion_required). Past its time limit it answers agent_run_time_limit, keeping the work saved so far: read get_workflow_draft.",
        aiSpendCapSentence,
      ].join(' '),
      inputSchema: refineWorkflowStepInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, stepId, ...parameters } = args;
      return runTool(async () =>
        jsonResult(await client().workflows.refineStep(id, stepId, parameters))
      );
    }
  );

  server.registerTool(
    'link_workflow_steps',
    {
      title: 'Link workflow steps',
      description:
        'Connect a slot of one draft step to another step, so a run leaving that slot enters it. The slot keys are in get_workflow_draft. A step of a published version answers workflow_draft_required.',
      inputSchema: linkWorkflowStepsInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().workflows.createLink(id, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'unlink_workflow_steps',
    {
      title: 'Unlink workflow steps',
      description: "Remove a link between two steps of a workflow's draft.",
      inputSchema: unlinkWorkflowStepsInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(async () => jsonResult(await client().workflows.deleteLink(args.id, args.linkId)))
  );

  server.registerTool(
    'get_workflow_step_email',
    {
      title: 'Get workflow step email',
      description:
        "Get a draft send-email step's email: its raw content (a rich-editor email is shown converted, with editor rich), sender, topic, transactional, contentRevision (pass it as ifContentRevision to update_workflow_step_email), readiness, and the CC, BCC and reply-to addresses a member set. A step whose email was never written answers workflow_step_email_not_found.",
      inputSchema: workflowStepInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () => jsonResult(await client().workflows.getStepEmail(args.id, args.stepId)))
  );

  server.registerTool(
    'update_workflow_step_email',
    {
      title: 'Update workflow step email',
      description: [
        "Write a draft send-email step's email from raw MJML or HTML content, under update_template's rules. For a step with no email yet, transactional and content are required. Afterwards a change to anything a send carries needs ifContentRevision (template_changed when stale), and raw content over a rich-editor email needs convertRichToRaw, which cannot be undone: ask the user first. It changes only the draft. Every write renders the sample: sampleData must be made up, never a real person's data (sample_data_not_synthetic), and when neither the call nor the step holds any it is generated, an AI call.",
        `transactional: ${transactionalSentence}`,
        secondaryRecipientsSentence,
      ].join(' '),
      inputSchema: updateWorkflowStepEmailInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, stepId, idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().workflows.updateStepEmail(id, stepId, parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'preview_workflow_step_email',
    {
      title: 'Preview workflow step email',
      description: [
        "Render a draft send-email step's email for 1 to 3 samples and see what it would send, writing nothing: as preview_template, with the claim check when judge is set.",
        'It is not read-only: with judge, or for content with an Adaptyle prompt, it uses AI credits. ' +
          aiSpendCapSentence,
      ].join(' '),
      inputSchema: previewWorkflowStepEmailInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { id, stepId, ...parameters } = args;
      return runTool(async () =>
        jsonResult(await client().workflows.previewStepEmail(id, stepId, parameters))
      );
    }
  );

  server.registerTool(
    'publish_workflow',
    {
      title: 'Publish workflow',
      description:
        "Publish a workflow's draft as its live version; its runs can send email and call external services. Publishing also resumes a paused workflow. A draft without changes answers workflow_not_dirty, and one that is not ready answers workflow_invalid with its issues in `error.issues`.",
      inputSchema: workflowActionInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().workflows.publish(args.id, { idempotencyKey })
      )
  );

  server.registerTool(
    'delete_workflow',
    {
      title: 'Delete workflow',
      description:
        'Delete a workflow that was never published, with its draft. A workflow with a published version answers workflow_published and is kept: pause it with pause_workflow, and a member deletes it in the app.',
      inputSchema: workflowInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => runTool(async () => jsonResult(await client().workflows.delete(args.id)))
  );

  server.registerTool(
    'pause_workflow',
    {
      title: 'Pause workflow',
      description:
        'Pause a workflow so no new runs start; runs in progress finish. Returns the updated workflow.',
      inputSchema: workflowActionInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().workflows.pause(args.id, { idempotencyKey })
      )
  );

  server.registerTool(
    'unpause_workflow',
    {
      title: 'Unpause workflow',
      description:
        'Resume a paused workflow so new runs start again, including the deliveries it held while paused; its runs can send email. Use the same idempotencyKey when retrying.',
      inputSchema: workflowActionInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().workflows.unpause(args.id, { idempotencyKey })
      )
  );

  server.registerTool(
    'list_workflow_runs',
    {
      title: 'List workflow runs',
      description: "List a workflow's runs.",
      inputSchema: workflowRunsInput,
      annotations: readOnlyAnnotations,
    },
    (args) => {
      const { id, ...parameters } = args;
      return runTool(async () => pageResult(await client().workflows.listRuns(id, parameters)));
    }
  );

  server.registerTool(
    'get_workflow_run',
    {
      title: 'Get workflow run',
      description:
        "Get one run of a workflow with its latest 100 history entries. To read older entries, call again with the run's `nextHistoryBeforeIndex` as `historyBefore`. An entry's `warning` says what a completed step left undone, such as how many contacts a run an API key or a connected app started did not subscribe because its trigger mapped no consent.",
      inputSchema: workflowRunInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () =>
        jsonResult(
          await client().workflows.getRun(args.id, args.runId, {
            historyBefore: args.historyBefore,
          })
        )
      )
  );
}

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

const idField = z.string().describe('The workflow id.');

const triggerWorkflowInput = z.object({
  reference: z.string().describe('The incoming-webhook step reference id.'),
  body: z.record(z.unknown()).optional().describe('The run input.'),
  idempotencyKey: idempotencyKeyField,
});
const workflowInput = z.object({ id: idField });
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
        'Resume a paused workflow so new runs start again; its runs can send email. Returns the updated workflow.',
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
        "Get one run of a workflow with its latest 100 history entries. To read older entries, call again with the run's `nextHistoryBeforeIndex` as `historyBefore`.",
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

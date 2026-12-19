import { performance } from 'node:perf_hooks';
import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type {
  CallToolResult,
  ServerNotification,
  ServerRequest,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { Maxclicks, TemplateGeneration } from 'maxclicks';
import { config } from '../config.js';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, runIdempotentTool, runTool } from './helpers.js';
import { aiSpendCapSentence, idempotencyKeyField, readOnlyAnnotations } from './shared.js';

type ToolExtra = RequestHandlerExtra<ServerRequest, ServerNotification>;

const finalStatuses: ReadonlySet<TemplateGeneration['status']> = new Set([
  'completed',
  'failed',
  'interrupted',
  'cancelled',
]);

const thumbnailMimeTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const loopbackHostnames = new Set(['localhost', '127.0.0.1', '[::1]']);

const requirementsField = z
  .string()
  .min(1)
  .max(8000)
  .describe(
    "What the email is for and what it says, as text, up to 8,000 characters. No URL in it is fetched and no record value is read: describe the data, never paste a real person's."
  );
const expectationsField = z
  .string()
  .nullable()
  .optional()
  .describe('How the result should look or what it must avoid, checked before it finishes.');
const modelField = z
  .string()
  .nullable()
  .optional()
  .describe("The model to generate with; null keeps the workspace's default.");
const generationIdField = z.string().describe('The template generation id.');

const generateTemplateInput = z.object({
  requirements: requirementsField,
  expectations: expectationsField,
  model: modelField,
  idempotencyKey: idempotencyKeyField,
});
const refineTemplateInput = z.object({
  templateId: z.string().describe('The template to refine in place (get_template).'),
  requirements: requirementsField,
  expectations: expectationsField,
  model: modelField,
  idempotencyKey: idempotencyKeyField,
});
const generationInput = z.object({ id: generationIdField });

const waitSentence = `It waits for the generation inside this call, up to ${Math.round(config.templateGeneration.waitMilliseconds / 1000)} seconds, reporting progress, then returns the generation: when it completed, its templateId, readiness, preview and a thumbnail when one is small enough; when it is still running, finished is false and you read it later with get_template_generation (or stop it with cancel_template_generation). A generation runs up to 15 minutes.`;

const sampleDataWarningSentence =
  'When its sample data fails three times in a row, a generation stops trying and completes with the template it saved; while that template has no sample data, warnings holds template_sample_data_missing, it is not sendable, and you add made-up sample data with update_template (sampleData) or start a new generation.';

const generationSentences = [
  'No person is asked during a generation: it proceeds from the requirements and lists what is missing in its report. It reads no record values, and its sample data is made up.',
  'It uses AI credits; the free preview allowance does not fund it. A workspace runs two generations at a time: a third answers template_generation_limit, so wait for one to finish.',
  sampleDataWarningSentence,
  aiSpendCapSentence,
];

async function sendProgress(extra: ToolExtra, progress: number, message: string): Promise<void> {
  const progressToken = extra._meta?.progressToken;
  if (progressToken === undefined) return;
  try {
    await extra.sendNotification({
      method: 'notifications/progress',
      params: { progressToken, progress, message },
    });
  } catch {
    // A client that stopped listening for progress still gets the result.
  }
}

/** Reads the generation until it is final, the wait bound passes or the client cancels the call. */
async function waitForGeneration(
  client: () => Maxclicks,
  started: TemplateGeneration,
  startedAt: number,
  extra: ToolExtra
): Promise<TemplateGeneration> {
  const deadline = startedAt + config.templateGeneration.waitMilliseconds;
  let generation = started;
  let reads = 0;
  await sendProgress(extra, reads, `Generation ${generation.id} is ${generation.status}.`);
  while (!finalStatuses.has(generation.status) && !extra.signal.aborted) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) break;
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(config.templateGeneration.pollIntervalMilliseconds, remaining))
    );
    if (extra.signal.aborted || performance.now() >= deadline) break;
    generation = await client().templates.getGeneration(generation.id);
    reads += 1;
    await sendProgress(extra, reads, `Generation ${generation.id} is ${generation.status}.`);
  }
  return generation;
}

/** Fetches the thumbnail the API named, only when it is a small image, so it can ride beside the answer. */
async function readThumbnail(
  generation: TemplateGeneration
): Promise<CallToolResult['content'][number] | null> {
  const thumbnailUrl = generation.preview?.thumbnailUrl ?? null;
  if (thumbnailUrl === null) return null;
  let url: URL;
  try {
    url = new URL(thumbnailUrl);
  } catch {
    return null;
  }
  const isLoopback = loopbackHostnames.has(url.hostname);
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) ||
    url.username ||
    url.password
  )
    return null;
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(config.templateGeneration.thumbnailTimeoutMilliseconds),
    });
    const mimeType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
    const declaredLength = Number(response.headers.get('content-length'));
    if (
      !response.ok ||
      response.body === null ||
      !thumbnailMimeTypes.has(mimeType) ||
      declaredLength > config.templateGeneration.thumbnailMaximumBytes
    ) {
      await response.body?.cancel();
      return null;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > config.templateGeneration.thumbnailMaximumBytes) return null;
      chunks.push(chunk);
    }
    return { type: 'image', data: Buffer.concat(chunks).toString('base64'), mimeType };
  } catch {
    return null;
  }
}

async function thumbnailContent(
  generation: TemplateGeneration
): Promise<CallToolResult['content']> {
  if (generation.status !== 'completed') return [];
  const thumbnail = await readThumbnail(generation);
  return thumbnail === null ? [] : [thumbnail];
}

function describeWaitedGeneration(generation: TemplateGeneration) {
  const finished = finalStatuses.has(generation.status);
  return {
    finished,
    generation,
    ...(finished
      ? {}
      : {
          next: `The generation is still ${generation.status}. Read it with get_template_generation and id ${generation.id}, or stop it with cancel_template_generation.`,
        }),
  };
}

export function registerTemplateGenerationTools(
  server: ToolRegistry,
  client: () => Maxclicks
): void {
  server.registerTool(
    'generate_template',
    {
      title: 'Generate template',
      description: [
        'Create a new template from requirements: the template specialist designs the email, renders it with made-up sample data, checks the result and iterates. It sends nothing; preview the result with preview_template before any send_template.',
        waitSentence,
        ...generationSentences,
      ].join(' '),
      inputSchema: generateTemplateInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args, extra) => {
      const startedAt = performance.now();
      const { idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(
        providedKey,
        async (idempotencyKey) => {
          const started = await client().templates.generate(
            { ...parameters, templateId: null },
            { idempotencyKey }
          );
          return describeWaitedGeneration(
            await waitForGeneration(client, started, startedAt, extra)
          );
        },
        (answer) => thumbnailContent(answer.generation)
      );
    }
  );

  server.registerTool(
    'refine_template',
    {
      title: 'Refine template',
      description: [
        "Change an existing template from requirements: the template specialist edits it in place, renders it with made-up sample data, checks the result and iterates. The edit is live, with no draft, like update_template: the next send uses your changes, so ask the user before refining a template that is in use.",
        waitSentence,
        ...generationSentences,
      ].join(' '),
      inputSchema: refineTemplateInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args, extra) => {
      const startedAt = performance.now();
      const { idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(
        providedKey,
        async (idempotencyKey) => {
          const started = await client().templates.generate(parameters, { idempotencyKey });
          return describeWaitedGeneration(
            await waitForGeneration(client, started, startedAt, extra)
          );
        },
        (answer) => thumbnailContent(answer.generation)
      );
    }
  );

  server.registerTool(
    'get_template_generation',
    {
      title: 'Get template generation',
      description: `Read a template generation started by generate_template or refine_template: its status (queued, running, completed, failed, interrupted or cancelled), the template it created or refined, the specialist's report, and the template's readiness, preview (subject, preview text, thumbnail) and warnings read as they are now. An interrupted generation may still name a partial template. ${sampleDataWarningSentence} Generations are kept 30 days after they finish.`,
      inputSchema: generationInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () => {
        const generation = await client().templates.getGeneration(args.id);
        const result = jsonResult(generation);
        return { content: [...result.content, ...(await thumbnailContent(generation))] };
      })
  );

  server.registerTool(
    'cancel_template_generation',
    {
      title: 'Cancel template generation',
      description:
        'Stop a template generation. A queued one is cancelled at once; a running one stops at its next step, after a model call in progress finishes and is paid for, so read it again with get_template_generation to see cancelled. A template it already wrote is kept. A finished generation answers template_generation_finished.',
      inputSchema: generationInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => runTool(async () => jsonResult(await client().templates.cancelGeneration(args.id)))
  );
}

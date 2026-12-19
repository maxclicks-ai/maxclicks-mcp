import { randomUUID } from 'node:crypto';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { MaxclicksError, MaxclicksSpendCapError } from 'maxclicks';
import { recordUpstreamError } from '../metrics.js';
import { currentToolCall } from '../toolCalls.js';

/** Wraps any JSON-serializable value as a text tool result. */
export function jsonResult(data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data ?? null, null, 2) }] };
}

/** Renders one page of a list: its items and its pagination. Warnings are appended by the tool call itself. */
export function pageResult(page: { data: unknown; pagination: unknown }): CallToolResult {
  return jsonResult({ data: page.data, pagination: page.pagination });
}

/**
 * Runs a tool body, converting a thrown error into a structured error result: status, code, type, message,
 * the request id to quote to support, and the API's structured detail (`issues`, `approval`, and on a cap refusal
 * `spendCap` with `resetsAt`).
 */
export async function runTool(
  run: () => Promise<CallToolResult>,
  idempotencyKey: string | null = null
): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    recordUpstreamError(currentToolCall()?.tool ?? 'unknown', error);
    const result = {
      error: describeError(error),
      ...(idempotencyKey === null ? {} : { idempotencyKey }),
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: true };
  }
}

/**
 * Runs a write the API deduplicates by `Idempotency-Key`. The key is generated when the caller omits it, and
 * it is returned on success and on failure, so a retry after a timeout can reuse it. `attachments` adds content
 * after the JSON answer, such as an image.
 */
export function runIdempotentTool<Answer extends object>(
  providedKey: string | undefined,
  run: (idempotencyKey: string) => Promise<Answer>,
  attachments: (answer: Answer) => Promise<CallToolResult['content']> = async () => []
): Promise<CallToolResult> {
  const idempotencyKey = providedKey ?? randomUUID();
  return runTool(async () => {
    const answer = await run(idempotencyKey);
    const result = jsonResult({ idempotencyKey, ...answer });
    return { content: [...result.content, ...(await attachments(answer))] };
  }, idempotencyKey);
}

function describeError(error: unknown): {
  status: number | null;
  code: string | null;
  type: string | null;
  message: string;
  requestId: string | null;
  issues: unknown;
  approval?: unknown;
  spendCap?: unknown;
  resetsAt?: string | null;
} {
  if (!(error instanceof MaxclicksError))
    return {
      status: null,
      code: null,
      type: null,
      message: error instanceof Error ? error.message : String(error),
      requestId: null,
      issues: null,
    };

  const body = readErrorBody(error.raw);
  return {
    status: error.status,
    code: error.code,
    type: error.type,
    message: error.message,
    requestId:
      (typeof body?.requestId === 'string' ? body.requestId : null) ??
      error.headers?.['x-request-id'] ??
      null,
    issues: body?.issues ?? null,
    ...(body?.approval ? { approval: body.approval } : {}),
    ...(error instanceof MaxclicksSpendCapError
      ? { spendCap: body?.spendCap ?? null, resetsAt: error.resetsAt }
      : {}),
  };
}

function readErrorBody(raw: unknown): Record<string, unknown> | null {
  if (raw === null || typeof raw !== 'object') return null;
  const body = (raw as { error?: unknown }).error;
  return body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : null;
}

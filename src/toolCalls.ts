import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { metrics } from './metrics.js';

export interface ToolCall {
  readonly tool: string;
  readonly warnings: string[];
}

/** The registration surface the tool modules use; every tool registered through it is observed. */
export type ToolRegistry = Pick<McpServer, 'registerTool'>;

type ToolCallback = (...parameters: never[]) => CallToolResult | Promise<CallToolResult>;

const toolCalls = new AsyncLocalStorage<ToolCall>();

export function currentToolCall(): ToolCall | null {
  return toolCalls.getStore() ?? null;
}

export function observeToolCalls(server: McpServer): ToolRegistry {
  return {
    registerTool: (name, definition, callback) =>
      server.registerTool(name, definition, observeToolCall(name, callback)),
  };
}

function observeToolCall<Callback extends ToolCallback>(
  tool: string,
  callback: Callback
): Callback {
  const observed = async (...parameters: Parameters<Callback>): Promise<CallToolResult> => {
    const call: ToolCall = { tool, warnings: [] };
    const startedAt = performance.now();
    let outcome = 'exception';
    try {
      const result = await toolCalls.run(call, () => callback(...parameters));
      outcome = result.isError === true ? 'error' : 'success';
      if (result.isError === true || call.warnings.length === 0) return result;
      return {
        ...result,
        content: [
          ...result.content,
          { type: 'text', text: JSON.stringify({ warnings: call.warnings }, null, 2) },
        ],
      };
    } finally {
      metrics.toolCalls.inc({ tool, outcome });
      metrics.toolCallSeconds.observe({ tool, outcome }, (performance.now() - startedAt) / 1000);
    }
  };
  return observed as unknown as Callback;
}

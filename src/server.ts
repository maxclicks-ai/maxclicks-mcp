import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Maxclicks } from 'maxclicks';
import { createApiClient } from './apiClient.js';
import { currentToolCall, observeToolCalls } from './toolCalls.js';
import { registerAllTools } from './tools/index.js';
import { SERVER_NAME, SERVER_TITLE, VERSION } from './version.js';

const INSTRUCTIONS = `These tools work in one maxclicks workspace: the one the API key or OAuth connection belongs to. whoami names it.

Every record and event belongs to a schema (contact, object or event). Before writing records or firing events, call list_schemas and list_attributes to learn the schemas (by id or slug) and their attribute keys. This server reads schemas and attributes but cannot change them: if an attribute you need is missing, ask the user to add it in the maxclicks app.

Records are flat: base fields and custom attribute keys go at the top level. Contacts are identified by id, then userId, then email, then phone; objects by id, then externalId. upsert_record creates or updates; create_record fails on an existing identifier.

A contact created without subscriptions starts unsubscribed. Subscribing a contact requires consent.source, which records where and how the person agreed.

send_template and send_broadcast email real people, and sent email cannot be recalled.

Tools that accept idempotencyKey return the key they used. To retry such a call after it failed or timed out, call it again with the same idempotencyKey so the change is applied once.

A failed call returns an error with its status, code, message and requestId. Quote the requestId when reporting a problem to maxclicks.`;

/** The credential and agent session a server instance calls the maxclicks API with. */
export interface ApiConnection {
  /** Replaced when the client presents a refreshed token, so tool calls never use an expired one. */
  token: string;
  readonly sessionId: string;
  readonly apiBaseUrl: string;
}

export function buildServer(connection: ApiConnection): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, title: SERVER_TITLE, version: VERSION },
    { instructions: INSTRUCTIONS }
  );

  const client = (): Maxclicks => {
    const call = currentToolCall();
    const agent = server.server.getClientVersion();
    return createApiClient({
      token: connection.token,
      apiBaseUrl: connection.apiBaseUrl,
      hints: {
        agentSession: connection.sessionId,
        agentClient: agent === undefined ? null : `${agent.name}/${agent.version}`,
        tool: call?.tool ?? null,
      },
      onWarning: call === null ? null : (warnings) => call.warnings.push(...warnings),
    });
  };

  registerAllTools(observeToolCalls(server), client);
  return server;
}

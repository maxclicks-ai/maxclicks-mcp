import { randomUUID } from 'node:crypto';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createApiClient } from '../apiClient.js';
import { config } from '../config.js';
import { type ApiConnection, buildServer } from '../server.js';

/** Runs the MCP server over stdio, keyed by the MAXCLICKS_API_KEY environment variable. */
export async function startStdio(options: { apiBaseUrl: string }): Promise<void> {
  if (config.apiKey === null) {
    console.error(
      'MAXCLICKS_API_KEY is required for stdio mode. Create a key in the maxclicks app under Settings, Developers, API keys.'
    );
    process.exit(1);
  }

  const connection: ApiConnection = {
    token: config.apiKey,
    sessionId: randomUUID(),
    apiBaseUrl: options.apiBaseUrl,
  };
  await createApiClient({
    token: connection.token,
    apiBaseUrl: connection.apiBaseUrl,
    hints: { agentSession: connection.sessionId, agentClient: null, tool: null },
    onWarning: null,
  }).me();
  const server = buildServer(connection);
  await server.connect(new StdioServerTransport());
  console.error('maxclicks MCP (stdio) ready.');
}

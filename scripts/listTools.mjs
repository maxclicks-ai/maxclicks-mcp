import { existsSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

/** Lists the tools and the instructions of the built server, connected in memory; no tool is called. */
export async function listTools() {
  if (!existsSync(new URL('../build/server.js', import.meta.url)))
    throw new Error('The server is not built. Run npm run build first.');
  const { buildServer } = await import('../build/server.js');

  const server = buildServer({
    token: 'listing-only',
    sessionId: 'listing-only',
    apiBaseUrl: 'http://127.0.0.1:9/v1',
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'maxclicks-mcp-checks', version: '1.0.0' });
  await client.connect(clientTransport);
  try {
    const { tools } = await client.listTools();
    return { tools, instructions: client.getInstructions() ?? '' };
  } finally {
    await client.close();
    await server.close();
  }
}

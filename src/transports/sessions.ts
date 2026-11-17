import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Credential } from '../auth.js';
import { config } from '../config.js';
import { metrics } from '../metrics.js';
import { type ApiConnection, buildServer } from '../server.js';

interface Session {
  readonly id: string;
  readonly apiKeyId: string;
  readonly connection: ApiConnection;
  readonly server: McpServer;
  readonly transport: StreamableHTTPServerTransport;
  lastActiveAt: number;
}

type ClosingReason = 'idle' | 'capacity' | 'shutdown';

/**
 * The Streamable HTTP sessions this process holds in memory, bounded in total and per credential. The least
 * recently active session makes room for a new one, and an idle session is closed; either way its id then
 * answers 404, which tells the client to initialize a new session.
 */
export class SessionStore {
  private readonly sessions = new Map<string, Session>();
  private readonly sweeper: NodeJS.Timeout;

  constructor(private readonly apiBaseUrl: string) {
    this.sweeper = setInterval(() => this.closeIdle(), config.sessions.sweepMilliseconds);
    this.sweeper.unref();
  }

  /** A session answers only the credential that opened it; to anyone else it does not exist. */
  find(sessionId: string, credential: Credential): Session | null {
    const session = this.sessions.get(sessionId);
    if (session === undefined || session.apiKeyId !== credential.apiKeyId) return null;
    session.connection.token = credential.token;
    session.lastActiveAt = Date.now();
    return session;
  }

  /** Prepares a session for an initialize request; it is held only once the transport initializes it. */
  open(credential: Credential): { server: McpServer; transport: StreamableHTTPServerTransport } {
    const sessionId = randomUUID();
    const connection: ApiConnection = {
      token: credential.token,
      sessionId,
      apiBaseUrl: this.apiBaseUrl,
    };
    const server = buildServer(connection);
    const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => sessionId,
      onsessioninitialized: () =>
        this.hold({
          id: sessionId,
          apiKeyId: credential.apiKeyId,
          connection,
          server,
          transport,
          lastActiveAt: Date.now(),
        }),
    });
    transport.onclose = () => this.forget(sessionId, transport);
    return { server, transport };
  }

  /** Ends every standalone event stream, which no request completes on its own. */
  closeStandaloneStreams(): void {
    for (const session of this.sessions.values()) session.transport.closeStandaloneSSEStream();
  }

  async closeAll(): Promise<void> {
    clearInterval(this.sweeper);
    await Promise.all(
      [...this.sessions.values()].map((session) => this.close(session, 'shutdown'))
    );
  }

  private hold(session: Session): void {
    const sameCredential = [...this.sessions.values()].filter(
      (held) => held.apiKeyId === session.apiKeyId
    );
    for (const held of leastRecentlyActive(
      sameCredential,
      config.sessions.maximumPerCredential - 1
    ))
      void this.close(held, 'capacity');
    for (const held of leastRecentlyActive(
      [...this.sessions.values()],
      config.sessions.maximum - 1
    ))
      void this.close(held, 'capacity');

    this.sessions.set(session.id, session);
    metrics.openedSessions.inc();
    metrics.openSessions.set(this.sessions.size);
  }

  private closeIdle(): void {
    const idleSince = Date.now() - config.sessions.idleMilliseconds;
    for (const session of this.sessions.values())
      if (session.lastActiveAt < idleSince) void this.close(session, 'idle');
  }

  private async close(session: Session, reason: ClosingReason): Promise<void> {
    if (this.sessions.get(session.id) !== session) return;
    this.sessions.delete(session.id);
    metrics.closedSessions.inc({ reason });
    metrics.openSessions.set(this.sessions.size);
    await session.server.close().catch(() => undefined);
  }

  private forget(sessionId: string, transport: StreamableHTTPServerTransport): void {
    const session = this.sessions.get(sessionId);
    if (session === undefined || session.transport !== transport) return;
    this.sessions.delete(sessionId);
    metrics.closedSessions.inc({ reason: 'client' });
    metrics.openSessions.set(this.sessions.size);
  }
}

/** The sessions beyond the newest `keep`, least recently active first. */
function leastRecentlyActive(sessions: readonly Session[], keep: number): readonly Session[] {
  if (sessions.length <= keep) return [];
  return [...sessions]
    .sort((first, second) => first.lastActiveAt - second.lastActiveAt)
    .slice(0, sessions.length - keep);
}

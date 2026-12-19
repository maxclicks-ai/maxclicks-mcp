import type { Server } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { hostHeaderValidation } from '@modelcontextprotocol/sdk/server/middleware/hostHeaderValidation.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import {
  type Credential,
  extractBearerToken,
  getRequesterAddress,
  verifyCredential,
} from '../auth.js';
import { config } from '../config.js';
import { collectProcessMetrics, metrics, metricsRegistry } from '../metrics.js';
import { buildServerCard } from '../serverCard.js';
import { adminToolNames } from '../tools/index.js';
import { SessionStore } from './sessions.js';

function rpcError(message: string): {
  jsonrpc: '2.0';
  error: { code: number; message: string };
  id: null;
} {
  return { jsonrpc: '2.0', error: { code: -32000, message }, id: null };
}

function callsAdminTool(body: unknown): boolean {
  const messages: readonly unknown[] = Array.isArray(body) ? body : [body];
  return messages.some((message) => {
    if (message === null || typeof message !== 'object') return false;
    const { method, params } = message as { method?: unknown; params?: unknown };
    if (method !== 'tools/call' || params === null || typeof params !== 'object') return false;
    const { name } = params as { name?: unknown };
    return typeof name === 'string' && adminToolNames.has(name);
  });
}

/**
 * Runs the MCP server over streamable HTTP as an OAuth 2.1 protected resource. Every request is authenticated
 * (MCP authorization, "Token Handling"): a session is bound to the key or connection that opened it and is
 * never itself a credential.
 */
export async function startHttp(options: {
  port: number;
  host: string;
  apiBaseUrl: string;
}): Promise<void> {
  const authorizationServer = config.authorizationServerUrl;
  if (authorizationServer === null)
    throw new Error(
      'MCP_AUTHORIZATION_SERVER_URL is required when MCP_PUBLIC_URL is set. Set it to the origin of the maxclicks authorization server that issues tokens for this resource: https://api.maxclicks.ai in production, http://localhost:7002 in local development.'
    );
  const publicUrl = new URL(config.publicUrl);
  if (!config.allowedHosts.includes(publicUrl.hostname.toLowerCase()))
    throw new Error(
      `MCP_ALLOWED_HOSTS must include ${publicUrl.hostname}, the host of MCP_PUBLIC_URL, or no client can reach this server.`
    );

  const resourceMetadataPath = `/.well-known/oauth-protected-resource${publicUrl.pathname}`;
  const resourceMetadataUrl = new URL(resourceMetadataPath, publicUrl).href;
  const serverCard = buildServerCard(config.publicUrl);
  const routes = new Set([
    '/mcp',
    '/health',
    '/metrics',
    '/.well-known/mcp/server-card.json',
    '/mcp/server-card',
    '/.well-known/oauth-protected-resource',
    resourceMetadataPath,
  ]);

  collectProcessMetrics();
  const sessions = new SessionStore(options.apiBaseUrl);
  let draining = false;
  let activeRequests = 0;
  let onDrained: (() => void) | null = null;

  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.once('close', () =>
      metrics.httpRequests.inc({
        route: routes.has(req.path) ? req.path : 'other',
        method: req.method,
        status: String(res.statusCode),
      })
    );
    next();
  });
  app.use(hostHeaderValidation(config.allowedHosts));
  app.use((req, res, next) => {
    if (draining) {
      res.set('Connection', 'close').set('Retry-After', '5');
      res.status(503).json(rpcError('The server is restarting. Retry shortly.'));
      return;
    }
    if (req.method === 'GET' && req.path === '/mcp') return next();
    activeRequests++;
    res.once('close', () => {
      activeRequests--;
      if (activeRequests === 0) onDrained?.();
    });
    next();
  });
  app.use(cors({ exposedHeaders: ['mcp-session-id', 'WWW-Authenticate', 'Retry-After'] }));
  app.use(express.json({ limit: config.maximumRequestBodyBytes }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', metricsRegistry.contentType).set('Cache-Control', 'no-store');
    res.send(await metricsRegistry.metrics());
  });

  const sendServerCard = (_req: Request, res: Response): void => {
    res.set('Cache-Control', `public, max-age=${config.metadataCacheSeconds}`);
    res.json(serverCard);
  };
  app.get('/.well-known/mcp/server-card.json', sendServerCard);
  app.get('/mcp/server-card', sendServerCard);

  // RFC 9728. The root document names the origin, which the authorization server accepts for this server too.
  const sendResourceMetadata =
    (resource: string) =>
    (_req: Request, res: Response): void => {
      res.set('Cache-Control', `public, max-age=${config.metadataCacheSeconds}`);
      res.json({
        resource,
        authorization_servers: [authorizationServer],
        scopes_supported: config.scopes.supported,
        bearer_methods_supported: ['header'],
        resource_name: 'maxclicks MCP server',
        resource_documentation: config.documentationUrl,
      });
    };
  app.get(resourceMetadataPath, sendResourceMetadata(config.publicUrl));
  app.get('/.well-known/oauth-protected-resource', sendResourceMetadata(publicUrl.origin));

  const challenge = (res: Response, error: { code: string; description: string } | null): void => {
    const parameters = [
      ...(error ? [`error="${error.code}"`, `error_description="${error.description}"`] : []),
      `resource_metadata="${resourceMetadataUrl}"`,
      `scope="${config.scopes.challenged.join(' ')}"`,
    ];
    res
      .status(401)
      .set('WWW-Authenticate', `Bearer ${parameters.join(', ')}`)
      .json(rpcError(error?.description ?? 'Authorization required.'));
  };

  const authenticate = async (req: Request, res: Response): Promise<Credential | null> => {
    const token = extractBearerToken(req);
    if (token === null) {
      metrics.authenticationFailures.inc({ reason: 'missing' });
      challenge(res, null);
      return null;
    }

    const check = await verifyCredential(token, getRequesterAddress(req), options.apiBaseUrl);
    switch (check.outcome) {
      case 'verified':
        if (
          check.credential.oauth !== null &&
          check.credential.oauth.resource !== config.publicUrl
        ) {
          metrics.authenticationFailures.inc({ reason: 'wrong_resource' });
          challenge(res, {
            code: 'invalid_token',
            description: 'This token was issued for a different resource.',
          });
          return null;
        }
        return check.credential;

      case 'rejected':
        metrics.authenticationFailures.inc({ reason: 'rejected' });
        challenge(res, { code: 'invalid_token', description: 'The token is invalid or expired.' });
        return null;

      case 'throttled':
        metrics.authenticationFailures.inc({ reason: 'throttled' });
        res
          .status(429)
          .set('Retry-After', String(check.retryAfterSeconds))
          .json(
            rpcError(
              'Too many requests with invalid credentials came from this address. Retry after the number of seconds in Retry-After.'
            )
          );
        return null;

      case 'unavailable':
        metrics.authenticationFailures.inc({ reason: 'unavailable' });
        res
          .status(502)
          .json(
            rpcError('Could not reach the maxclicks API to verify the credential. Retry shortly.')
          );
        return null;
    }
  };

  /** OAuth scopes narrow a connection, and the Admin tools need Admin, so a client is told to step up first. */
  const challengeMissingAdminScope = (res: Response, credential: Credential): boolean => {
    if (credential.oauth === null || credential.oauth.scopes.includes('admin')) return false;
    const scopes = config.scopes.supported.filter(
      (scope) => scope === 'admin' || credential.oauth?.scopes.includes(scope)
    );
    metrics.scopeChallenges.inc({ scope: 'admin' });
    res
      .status(403)
      .set(
        'WWW-Authenticate',
        `Bearer error="insufficient_scope", scope="${scopes.join(' ')}", resource_metadata="${resourceMetadataUrl}", error_description="This tool requires the admin scope."`
      )
      .json(
        rpcError(
          "This tool manages suppressions, erasure or API keys and needs the Admin permission, which this connection was not granted. Connect again and grant Admin, or use an admin's API key."
        )
      );
    return true;
  };

  app.post('/mcp', async (req, res) => {
    try {
      const credential = await authenticate(req, res);
      if (!credential) return;

      const sessionId = req.header('mcp-session-id');
      if (sessionId !== undefined) {
        const session = sessions.find(sessionId, credential);
        if (session === null) {
          res
            .status(404)
            .json(rpcError('Session not found. Start a new session with an initialize request.'));
          return;
        }
        if (callsAdminTool(req.body) && challengeMissingAdminScope(res, credential)) return;
        await session.transport.handleRequest(req, res, req.body);
        return;
      }

      if (!isInitializeRequest(req.body)) {
        res
          .status(400)
          .json(rpcError('Missing session id; the first request must be an initialize request.'));
        return;
      }

      const { server, transport } = sessions.open(credential);
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error('MCP POST error:', error);
      if (!res.headersSent) res.status(500).json(rpcError('Internal server error.'));
    }
  });

  const handleSessionRequest = async (req: Request, res: Response): Promise<void> => {
    try {
      const credential = await authenticate(req, res);
      if (!credential) return;
      const sessionId = req.header('mcp-session-id');
      const session = sessionId === undefined ? null : sessions.find(sessionId, credential);
      if (session === null) {
        res.status(404).end();
        return;
      }
      await session.transport.handleRequest(req, res);
    } catch (error) {
      console.error('MCP session error:', error);
      if (!res.headersSent) res.status(500).end();
    }
  };
  app.get('/mcp', handleSessionRequest);
  app.delete('/mcp', handleSessionRequest);

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    const type = (error as { type?: unknown } | null)?.type;
    if (type === 'entity.too.large') {
      res.status(413).json(rpcError('The request body is too large.'));
      return;
    }
    if (type === 'entity.parse.failed') {
      res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32700, message: 'Parse error: the body is not JSON.' },
        id: null,
      });
      return;
    }
    console.error('MCP request error:', error);
    res.status(500).json(rpcError('Internal server error.'));
  });

  const server = await new Promise<Server>((resolve, reject) => {
    const listening: Server = app.listen(options.port, options.host, (error?: Error) => {
      if (error) reject(error);
      else resolve(listening);
    });
  });
  console.error(`maxclicks MCP (http) listening on http://${options.host}:${options.port}/mcp`);

  const drain = async (signal: string): Promise<void> => {
    draining = true;
    console.error(
      `maxclicks MCP received ${signal}; draining for up to ${config.drainMilliseconds} ms.`
    );
    server.close();
    server.closeIdleConnections();
    sessions.closeStandaloneStreams();
    if (activeRequests > 0)
      await Promise.race([
        new Promise<void>((resolve) => {
          onDrained = resolve;
        }),
        delay(config.drainMilliseconds),
      ]);
    await sessions.closeAll();
    server.closeAllConnections();
    process.exit(0);
  };
  process.once('SIGTERM', () => void drain('SIGTERM'));
  process.once('SIGINT', () => void drain('SIGINT'));
}

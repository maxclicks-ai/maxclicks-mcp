import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Request } from 'express';
import { MaxclicksAuthenticationError } from 'maxclicks';
import { createApiClient } from './apiClient.js';
import { config } from './config.js';
import { metrics, recordUpstreamError } from './metrics.js';
import { normalizeIpAddress } from './normalizeIpAddress.js';

const BEARER_PREFIX = 'bearer ';

/** A verified credential: a workspace API key, or an OAuth access token acting as its connection's key. */
export interface Credential {
  readonly token: string;
  /** The key or connection the credential acts as; a session stays bound to it. */
  readonly apiKeyId: string;
  readonly oauth: {
    readonly clientId: string;
    readonly resource: string;
    readonly scopes: readonly string[];
    readonly expiresAt: string;
  } | null;
}

export type CredentialCheck =
  | { readonly outcome: 'verified'; readonly credential: Credential }
  | { readonly outcome: 'rejected' }
  | { readonly outcome: 'throttled'; readonly retryAfterSeconds: number }
  | { readonly outcome: 'unavailable' };

const verifiedCredentials = new Map<
  string,
  { readonly credential: Credential; readonly verifiedAt: number }
>();
const rejectedCredentials = new Map<string, number>();
const failuresByRequester = new Map<
  string,
  { readonly windowStartedAt: number; failures: number }
>();
const pendingChecks = new Map<string, Promise<CredentialCheck>>();

/** The bearer token from `Authorization`, or else from the `X-Maxclicks-API-Key` header. Never from the URL. */
export function extractBearerToken(req: Request): string | null {
  const authorization = req.header('authorization');
  if (authorization)
    return authorization.toLowerCase().startsWith(BEARER_PREFIX)
      ? authorization.slice(BEARER_PREFIX.length).trim() || null
      : authorization;

  const custom = req.header('x-maxclicks-api-key');
  return custom && custom.length > 0 ? custom : null;
}

/**
 * The address a request comes from. `CF-Connecting-IP` counts only when the TCP peer is an exact trusted proxy
 * and the request carries exactly one such header; otherwise the socket's own address does.
 */
export function getRequesterAddress(request: IncomingMessage): string | null {
  const peer = normalizeIpAddress(request.socket.remoteAddress);
  if (peer === null || !config.trustedProxyAddresses.includes(peer)) return peer;
  const forwarded = request.headers['cf-connecting-ip'];
  if (typeof forwarded !== 'string') return peer;
  let headerCount = 0;
  for (let index = 0; index < request.rawHeaders.length; index += 2)
    if (request.rawHeaders[index]?.toLowerCase() === 'cf-connecting-ip') headerCount++;
  if (headerCount !== 1) return peer;
  return normalizeIpAddress(forwarded) ?? peer;
}

/**
 * Verifies a token with `GET /v1/me`, at most once per token per cache window and never past an OAuth token's
 * expiry. A rejected token is remembered by its hash, and each requester may cause only a bounded number of
 * rejected verifications per window, so random tokens cannot each cost the API a call.
 */
export function verifyCredential(
  token: string,
  requesterAddress: string | null,
  apiBaseUrl: string
): Promise<CredentialCheck> {
  const tokenKey = hash(token);
  const now = Date.now();

  const cached = verifiedCredentials.get(tokenKey);
  if (cached !== undefined) {
    const expired =
      cached.credential.oauth !== null && Date.parse(cached.credential.oauth.expiresAt) <= now;
    if (!expired && now - cached.verifiedAt < config.credentials.cacheMilliseconds)
      return Promise.resolve({ outcome: 'verified', credential: cached.credential });
    verifiedCredentials.delete(tokenKey);
    if (expired) {
      remember(
        rejectedCredentials,
        tokenKey,
        now + config.credentials.rejectedCacheMilliseconds,
        config.credentials.maximumRejectedCached
      );
      return Promise.resolve({ outcome: 'rejected' });
    }
  }

  const rejectedUntil = rejectedCredentials.get(tokenKey);
  if (rejectedUntil !== undefined) {
    if (rejectedUntil > now) return Promise.resolve({ outcome: 'rejected' });
    rejectedCredentials.delete(tokenKey);
  }

  const pending = pendingChecks.get(tokenKey);
  if (pending !== undefined) return pending;

  const requesterKey = hash(requesterAddress ?? 'unknown');
  const retryAfterSeconds = throttleSeconds(requesterKey, now);
  if (retryAfterSeconds !== null)
    return Promise.resolve({ outcome: 'throttled', retryAfterSeconds });

  const check = askApi(token, tokenKey, requesterKey, apiBaseUrl).finally(() =>
    pendingChecks.delete(tokenKey)
  );
  pendingChecks.set(tokenKey, check);
  return check;
}

async function askApi(
  token: string,
  tokenKey: string,
  requesterKey: string,
  apiBaseUrl: string
): Promise<CredentialCheck> {
  try {
    const me = await createApiClient({
      token,
      apiBaseUrl,
      hints: { agentSession: null, agentClient: null, tool: null },
      onWarning: null,
    }).me();
    metrics.credentialVerifications.inc({ outcome: 'verified' });
    const credential: Credential = { token, apiKeyId: me.apiKey.id, oauth: me.oauth ?? null };
    remember(
      verifiedCredentials,
      tokenKey,
      { credential, verifiedAt: Date.now() },
      config.credentials.maximumCached
    );
    return { outcome: 'verified', credential };
  } catch (error) {
    if (error instanceof MaxclicksAuthenticationError) {
      metrics.credentialVerifications.inc({ outcome: 'rejected' });
      const now = Date.now();
      remember(
        rejectedCredentials,
        tokenKey,
        now + config.credentials.rejectedCacheMilliseconds,
        config.credentials.maximumRejectedCached
      );
      recordFailure(requesterKey, now);
      return { outcome: 'rejected' };
    }
    metrics.credentialVerifications.inc({ outcome: 'unavailable' });
    recordUpstreamError('verify_credential', error);
    return { outcome: 'unavailable' };
  }
}

function throttleSeconds(requesterKey: string, now: number): number | null {
  const window = failuresByRequester.get(requesterKey);
  if (window === undefined) return null;
  const endsAt = window.windowStartedAt + config.authenticationFailures.windowMilliseconds;
  if (endsAt <= now) {
    failuresByRequester.delete(requesterKey);
    return null;
  }
  if (window.failures < config.authenticationFailures.maximumPerRequester) return null;
  return Math.ceil((endsAt - now) / 1000);
}

function recordFailure(requesterKey: string, now: number): void {
  const window = failuresByRequester.get(requesterKey);
  if (
    window !== undefined &&
    window.windowStartedAt + config.authenticationFailures.windowMilliseconds > now
  ) {
    window.failures++;
    return;
  }
  remember(
    failuresByRequester,
    requesterKey,
    { windowStartedAt: now, failures: 1 },
    config.authenticationFailures.maximumTrackedRequesters
  );
}

/** Sets an entry in a bounded map, evicting the oldest entries first. */
function remember<Value>(
  map: Map<string, Value>,
  key: string,
  value: Value,
  maximumSize: number
): void {
  map.delete(key);
  while (map.size >= maximumSize) {
    const oldest = map.keys().next();
    if (oldest.done === true) break;
    map.delete(oldest.value);
  }
  map.set(key, value);
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

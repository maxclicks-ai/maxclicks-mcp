import { normalizeIpAddress } from './normalizeIpAddress.js';

const productionPublicUrl = 'https://mcp.maxclicks.ai/mcp';
const productionAuthorizationServerUrl = 'https://api.maxclicks.ai';
const productionApiBaseUrl = 'https://api.maxclicks.ai/v1';

function readText(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

function readWholeNumber(name: string, fallback: number, minimum = 1): number {
  const value = readText(name);
  if (value === null) return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum)
    throw new Error(`${name} must be a whole number of at least ${minimum}.`);
  return number;
}

function readBelow(name: string, fallback: number, limit: number): number {
  const value = readWholeNumber(name, fallback);
  if (value >= limit) throw new Error(`${name} must be below ${limit}.`);
  return value;
}

function readList(name: string): readonly string[] | null {
  const value = readText(name);
  if (value === null) return null;
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function readTransport(): 'stdio' | 'http' {
  const value = readText('TRANSPORT') ?? 'stdio';
  if (value !== 'stdio' && value !== 'http')
    throw new Error('TRANSPORT must be "stdio" or "http".');
  return value;
}

function readPort(): number {
  const port = readWholeNumber('PORT', 7004);
  if (port > 65535) throw new Error('PORT must be a TCP port, 1 to 65535.');
  return port;
}

function readPublicUrl(): {
  readonly url: string;
  readonly hostname: string;
  readonly isProduction: boolean;
} {
  const value = readText('MCP_PUBLIC_URL') ?? productionPublicUrl;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      'MCP_PUBLIC_URL must be the absolute URL clients connect to, for example https://mcp.maxclicks.ai/mcp.'
    );
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      'MCP_PUBLIC_URL must be an http or https URL with no credentials, query or fragment.'
    );
  const canonical = `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`;
  return {
    url: canonical,
    hostname: url.hostname,
    isProduction: canonical === productionPublicUrl,
  };
}

function readAuthorizationServerUrl(): string | null {
  const value = readText('MCP_AUTHORIZATION_SERVER_URL');
  if (value === null) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      'MCP_AUTHORIZATION_SERVER_URL must be the authorization server origin, for example https://api.maxclicks.ai.'
    );
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash)
    throw new Error(
      'MCP_AUTHORIZATION_SERVER_URL must be an origin only (scheme, host and port), for example https://api.maxclicks.ai.'
    );
  return url.origin;
}

function readTrustedProxyAddresses(): readonly string[] {
  const addresses = (readList('MCP_TRUSTED_PROXY_ADDRESSES') ?? []).map((value) => {
    const address = normalizeIpAddress(value);
    if (address === null)
      throw new Error(
        'MCP_TRUSTED_PROXY_ADDRESSES must contain only exact IP addresses, separated by commas.'
      );
    return address;
  });
  if (new Set(addresses).size !== addresses.length)
    throw new Error('MCP_TRUSTED_PROXY_ADDRESSES must not repeat an address.');
  return addresses;
}

const publicUrl = readPublicUrl();

const allowedHosts = [
  ...new Set(
    (
      readList('MCP_ALLOWED_HOSTS') ?? [
        publicUrl.hostname,
        'localhost',
        '127.0.0.1',
        'maxclicks-mcp',
      ]
    ).map((host) => host.toLowerCase())
  ),
];

export const config = {
  transport: readTransport(),
  host: readText('HOST') ?? '0.0.0.0',
  port: readPort(),
  apiKey: readText('MAXCLICKS_API_KEY'),
  apiBaseUrl: readText('MAXCLICKS_BASE_URL') ?? productionApiBaseUrl,

  /** The canonical URL clients connect to; an OAuth token must have been issued for exactly this resource. */
  publicUrl: publicUrl.url,
  productionPublicUrl,
  authorizationServerUrl:
    readAuthorizationServerUrl() ??
    (publicUrl.isProduction ? productionAuthorizationServerUrl : null),
  allowedHosts,
  trustedProxyAddresses: readTrustedProxyAddresses(),

  documentationUrl: 'https://docs.maxclicks.ai/ai/mcp',
  scopes: {
    supported: ['read', 'write', 'admin'],
    challenged: ['read', 'write'],
  },
  metadataCacheSeconds: 3600,
  maximumRequestBodyBytes: 10 * 1024 * 1024,
  reportedHintMaximumLength: 200,

  api: {
    // Below the 100 seconds after which Cloudflare cuts a proxied request that has sent no bytes.
    timeoutMilliseconds: readWholeNumber('MCP_API_TIMEOUT_MILLISECONDS', 85 * 1000),
    maximumRetries: readWholeNumber('MCP_API_MAXIMUM_RETRIES', 2, 0),
  },

  templateGeneration: {
    // A generation tool waits for its job inside the call, and the whole call must end below the 100 seconds after
    // which Cloudflare cuts a proxied request that has sent no bytes; past the wait it returns the generation id.
    waitMilliseconds: readBelow('MCP_TEMPLATE_GENERATION_WAIT_MILLISECONDS', 75 * 1000, 95 * 1000),
    pollIntervalMilliseconds: readWholeNumber(
      'MCP_TEMPLATE_GENERATION_POLL_INTERVAL_MILLISECONDS',
      3 * 1000
    ),
    thumbnailMaximumBytes: readWholeNumber('MCP_THUMBNAIL_MAXIMUM_BYTES', 512 * 1024),
    thumbnailTimeoutMilliseconds: readWholeNumber('MCP_THUMBNAIL_TIMEOUT_MILLISECONDS', 5 * 1000),
  },

  credentials: {
    cacheMilliseconds: readWholeNumber('MCP_CREDENTIAL_CACHE_MILLISECONDS', 60 * 1000),
    maximumCached: readWholeNumber('MCP_MAXIMUM_CACHED_CREDENTIALS', 1000),
    rejectedCacheMilliseconds: readWholeNumber(
      'MCP_REJECTED_CREDENTIAL_CACHE_MILLISECONDS',
      5 * 60 * 1000
    ),
    maximumRejectedCached: readWholeNumber('MCP_MAXIMUM_CACHED_REJECTED_CREDENTIALS', 10_000),
  },

  authenticationFailures: {
    windowMilliseconds: readWholeNumber(
      'MCP_AUTHENTICATION_FAILURE_WINDOW_MILLISECONDS',
      60 * 1000
    ),
    maximumPerRequester: readWholeNumber('MCP_MAXIMUM_AUTHENTICATION_FAILURES_PER_REQUESTER', 20),
    maximumTrackedRequesters: readWholeNumber('MCP_MAXIMUM_TRACKED_REQUESTERS', 10_000),
  },

  sessions: {
    maximum: readWholeNumber('MCP_MAXIMUM_SESSIONS', 500),
    maximumPerCredential: readWholeNumber('MCP_MAXIMUM_SESSIONS_PER_CREDENTIAL', 25),
    idleMilliseconds: readWholeNumber('MCP_SESSION_IDLE_MILLISECONDS', 30 * 60 * 1000),
    sweepMilliseconds: readWholeNumber('MCP_SESSION_SWEEP_MILLISECONDS', 60 * 1000),
  },

  // Below Docker's default 10 second stop grace period, so a drain finishes before the container is killed.
  drainMilliseconds: readWholeNumber('MCP_DRAIN_MILLISECONDS', 8 * 1000),
} as const;

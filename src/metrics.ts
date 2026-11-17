import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from '@prometheus-io/client';
import {
  MaxclicksConnectionError,
  MaxclicksRateLimitError,
  MaxclicksServerError,
  MaxclicksTimeoutError,
} from 'maxclicks';

const prefix = 'maxclicks_mcp_';

export const metricsRegistry = new Registry();

export const metrics = {
  httpRequests: new Counter({
    name: `${prefix}http_requests_total`,
    help: 'HTTP requests by route pattern, method and status; paths outside the known routes count as "other"',
    labelNames: ['route', 'method', 'status'],
    registers: [metricsRegistry],
  }),
  toolCalls: new Counter({
    name: `${prefix}tool_calls_total`,
    help: 'tools/call requests by tool and outcome: success, error (the tool answered with an error) or exception',
    labelNames: ['tool', 'outcome'],
    registers: [metricsRegistry],
  }),
  toolCallSeconds: new Histogram({
    name: `${prefix}tool_call_duration_seconds`,
    help: 'tools/call latency by tool and outcome, including the maxclicks API round trips the tool made',
    labelNames: ['tool', 'outcome'],
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 90],
    registers: [metricsRegistry],
  }),
  openSessions: new Gauge({
    name: `${prefix}sessions_open`,
    help: 'Streamable HTTP sessions currently held in memory',
    registers: [metricsRegistry],
  }),
  openedSessions: new Counter({
    name: `${prefix}sessions_opened_total`,
    help: 'Streamable HTTP sessions initialized',
    registers: [metricsRegistry],
  }),
  closedSessions: new Counter({
    name: `${prefix}sessions_closed_total`,
    help: 'Streamable HTTP sessions closed by reason: client, idle, capacity or shutdown',
    labelNames: ['reason'],
    registers: [metricsRegistry],
  }),
  authenticationFailures: new Counter({
    name: `${prefix}authentication_failures_total`,
    help: 'Requests refused before reaching a session, by reason: missing, rejected, wrong_resource, throttled or unavailable',
    labelNames: ['reason'],
    registers: [metricsRegistry],
  }),
  credentialVerifications: new Counter({
    name: `${prefix}credential_verifications_total`,
    help: 'GET /v1/me calls made to verify a credential, by outcome; cached answers are not counted',
    labelNames: ['outcome'],
    registers: [metricsRegistry],
  }),
  scopeChallenges: new Counter({
    name: `${prefix}scope_challenges_total`,
    help: 'Tool calls refused with an insufficient_scope challenge before dispatch',
    labelNames: ['scope'],
    registers: [metricsRegistry],
  }),
  upstreamErrors: new Counter({
    name: `${prefix}upstream_errors_total`,
    help: 'maxclicks API failures by operation (a tool, or verify_credential) and kind: server_error, rate_limited, timeout or connection',
    labelNames: ['operation', 'kind'],
    registers: [metricsRegistry],
  }),
};

export function collectProcessMetrics(): void {
  collectDefaultMetrics({ register: metricsRegistry, prefix });
}

export function recordUpstreamError(operation: string, error: unknown): void {
  const kind =
    error instanceof MaxclicksTimeoutError
      ? 'timeout'
      : error instanceof MaxclicksConnectionError
        ? 'connection'
        : error instanceof MaxclicksRateLimitError
          ? 'rate_limited'
          : error instanceof MaxclicksServerError
            ? 'server_error'
            : null;
  if (kind !== null) metrics.upstreamErrors.inc({ operation, kind });
}

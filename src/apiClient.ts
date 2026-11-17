import { Maxclicks } from 'maxclicks';
import { config } from './config.js';
import { SERVER_NAME, VERSION } from './version.js';

/**
 * What this server reports about the agent behind a call. The API records these as reported and never
 * authorizes, rate limits or attributes a surface by them.
 */
export interface ReportedHints {
  readonly agentSession: string | null;
  readonly agentClient: string | null;
  readonly tool: string | null;
}

export function createApiClient(options: {
  readonly token: string;
  readonly apiBaseUrl: string;
  readonly hints: ReportedHints;
  readonly onWarning: ((warnings: string[]) => void) | null;
}): Maxclicks {
  const headers: Record<string, string> = { 'X-Maxclicks-Client': `${SERVER_NAME}/${VERSION}` };
  if (options.hints.agentSession !== null)
    headers['X-Maxclicks-Agent-Session'] = encodeHint(options.hints.agentSession);
  if (options.hints.agentClient !== null)
    headers['X-Maxclicks-Agent-Client'] = encodeHint(options.hints.agentClient);
  if (options.hints.tool !== null) headers['X-Maxclicks-Tool'] = encodeHint(options.hints.tool);

  return new Maxclicks({
    apiKey: options.token,
    baseUrl: options.apiBaseUrl,
    timeoutMs: config.api.timeoutMilliseconds,
    maxRetries: config.api.maximumRetries,
    defaultHeaders: headers,
    onWarning: options.onWarning ?? undefined,
  });
}

/** A header value must be printable ASCII, and the client's self-description is arbitrary text. */
function encodeHint(value: string): string {
  return value
    .replace(/[\u{d800}-\u{dfff}]/gu, '\u{fffd}')
    .replace(/[^\x20-\x7e]/gu, (character) => encodeURIComponent(character))
    .slice(0, config.reportedHintMaximumLength);
}

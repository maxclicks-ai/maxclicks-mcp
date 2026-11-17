# maxclicks MCP Server: Design

> Status: 2.1.0. The server is a rewrite over the real Public API v1 (the previous server targeted an API that no longer exists): Streamable HTTP and stdio transports, the tool layer over the `maxclicks` SDK, API-key and OAuth 2.1 authentication, the served server card and protected resource metadata, and the hosting controls of section 4. `maxclicks-mcp` is published on npm; the hosted server at `mcp.maxclicks.ai` goes live with the production deploy, behind the production Caddy block that already proxies it.

## 1. Why a rewrite

The old `src/server.ts` was written against a fictional backend: it called `create-schema`, `create-attribute`, `create-object-schema`, `apiKeys.check`, page/per_page pagination, and named-array responses. None of that exists in the real maxclicks Public API v1, which is read only for schemas and attributes and unifies records under a schema-scoped surface. The rewrite is built entirely on the real contract, through the official `maxclicks` Node SDK.

Ground truth for the API: the `maxclicks-openapi` spec and the `maxclicks-node` SDK. The MCP server is a thin, well-described tool layer over that SDK. It invents no endpoints, and `scripts/check-parity.mjs` checks it against the spec's `x-maxclicks` registry.

## 2. Listing

| Where | What it reads | How maxclicks satisfies it |
| --- | --- | --- |
| MCP Registry | `server.json` and the npm package's `mcpName` | `server.json` names `ai.maxclicks/mcp`, the npm package (stdio, `MAXCLICKS_API_KEY`) and the hosted remote; the namespace is proven by DNS on `maxclicks.ai`. |
| Claude connectors directory, ChatGPT app directory | the hosted URL, OAuth, tool annotations, legal and support links | `discovery/README.md` holds the submission packets. |
| integrations.sh | `/.well-known/integrations.json` (v3), `/.well-known/mcp/server-card.json` | Draft in `discovery/integrations.json`; the card is served by this server and by the docs and landing sites. |

Every listing reads the same facts: the tool annotations (section 5), promotion-free descriptions, and the server card built from `src/serverCard.ts`. `scripts/check-tools.mjs` enforces the first two and keeps `discovery/mcp/server-card.json` equal to what the server serves at the production URL.

## 3. Authentication

### API key, bearer

The client presents a maxclicks API key; the server validates it and acts as that key.

- Remote (Streamable HTTP): the key comes from the `Authorization: Bearer <key>` header, or else the `X-Maxclicks-API-Key` header. A key in the URL is never accepted: a URL reaches access logs and browser history, and a client that cannot set headers signs in with OAuth instead.
- Local (stdio): `MAXCLICKS_API_KEY` in the environment.

Every tool call runs through the SDK with that credential, so the workspace and the permissions are enforced by the API, not re-implemented here.

### OAuth 2.1

The platform runs an OAuth 2.1 authorization server for the Public API and this server; its issuer is the API origin (`https://api.maxclicks.ai`). A client discovers everything from a `401`:

1. A request without a valid credential answers `401` with `WWW-Authenticate: Bearer resource_metadata="https://mcp.maxclicks.ai/.well-known/oauth-protected-resource/mcp", scope="read write"`.
2. That document (RFC 9728, also served at the root with the origin as its resource) names the authorization server, whose metadata (RFC 8414) advertises Client ID Metadata Documents and dynamic client registration (RFC 7591), authorization with PKCE S256, and token and revocation endpoints.
3. The person signs in to maxclicks, picks one workspace and the permissions to grant, and the client receives an access token bound to this server's URL (RFC 8707) plus a rotating refresh token.

What this server enforces:

- Every request is authenticated, never just the first one of a session. A session is bound to the key or connection that opened it and refuses every other credential, so a session id is never a credential.
- A credential is verified with `GET /v1/me` and remembered for a minute, never past an OAuth token's expiry. An OAuth token whose `oauth.resource` is not `MCP_PUBLIC_URL` is refused with `error="invalid_token"`, so a token approved for the Public API does not work here.
- A rejected token is remembered by its hash (never in plaintext), and each client address may cause only a bounded number of rejected checks per window, after which it is answered `429` without a call. Behind the edge proxy every request arrives from the proxy, so `CF-Connecting-IP` names the client only when the TCP peer is an exact address in `MCP_TRUSTED_PROXY_ADDRESSES` and the request carries exactly one such header; one flood therefore never locks out other clients.
- An OAuth connection without the `admin` scope that calls a suppression tool is answered `403` with `WWW-Authenticate: Bearer error="insufficient_scope", scope="read write admin", resource_metadata="..."` before the call is dispatched, so the client can step up.
- Tool calls use the newest token the client presents, so a refreshed token needs no new session.

Configuration: `MCP_PUBLIC_URL` is this server's canonical URL and must equal the platform's configured MCP resource exactly (`http://localhost:7004/mcp` locally). `MCP_AUTHORIZATION_SERVER_URL` names the authorization server the metadata publishes; it is never derived from `MAXCLICKS_BASE_URL`, so pointing the API at a private network never publishes a private URL.

## 4. Transports and hosting

- Remote: Streamable HTTP at `https://mcp.maxclicks.ai/mcp`, the Docker image on port 7004 behind the edge Caddy (`mcp.maxclicks.ai` in production, `mcp-stage.maxclicks.ai` for stage and OAuth rehearsal). The image builds from the monorepo root: `MCP_PACKAGE_SOURCE=registry` installs the published version (production), `local` installs a tarball `npm pack` wrote from the working tree (local builds and stage rehearsal before publication).
- Local: stdio via `npx -y maxclicks-mcp`, keyed by `MAXCLICKS_API_KEY`.
- The HTTP host also serves `GET /health`, `GET /metrics` (Prometheus; the edge answers 404 for it, Prometheus scrapes it on the private network), the server card and the protected resource metadata.
- Host header validation (DNS rebinding) applies to every path; `MCP_ALLOWED_HOSTS` defaults to the host of `MCP_PUBLIC_URL`, `localhost`, `127.0.0.1` and `maxclicks-mcp`, which admits the Docker health check and the Prometheus scrape.
- Sessions live in memory, so the hosted server runs as one replica. They are capped in total and per credential (the least recently active one makes room), and a session idle past `MCP_SESSION_IDLE_MILLISECONDS` is closed. A closed session's id answers `404`, which tells the client to initialize a new session.
- `SIGTERM` stops new requests (answered `503`), ends standalone event streams, lets requests in progress finish within `MCP_DRAIN_MILLISECONDS`, then closes every session and exits.
- Metrics: HTTP requests by route and status, `tools/call` count and latency by tool and outcome, open, opened and closed sessions, authentication failures by reason, credential checks, scope challenges and upstream API errors.
- Each API call carries `X-Maxclicks-Client: maxclicks-mcp/<version>`, `X-Maxclicks-Agent-Session` (the MCP session id; one per process over stdio), `X-Maxclicks-Agent-Client` (the client's name and version from `initialize`) and `X-Maxclicks-Tool`. The API stores them as reported hints and never authorizes by them.

Stack: the official MCP TypeScript SDK (`@modelcontextprotocol/sdk`) for the server, transports and host validation; `express` for the HTTP host and well-known routes; `zod` for tool input schemas; `@prometheus-io/client` for metrics; and `maxclicks` for every API call. `src/config.ts` is the only reader of the environment and holds every limit and URL.

## 5. Tool surface

The API is schema-scoped, so tool descriptions steer the model to discover the data model first (`list_schemas`, `list_attributes`) before writing records or events. There are no create-schema or create-attribute tools: the Public API cannot create them yet.

Every tool declares a title and all four annotations. They are hints for clients; the API's permissions are the enforcement, and approvals for go-live actions arrive with the governance gates.

- Read-only (`readOnlyHint` true, `destructiveHint` false, `idempotentHint` true, `openWorldHint` false), 32 tools: `whoami`, `list_schemas`, `get_schema`, `list_attributes`, `list_records`, `get_record`, `get_record_deletion`, `get_contact_audit_trail`, `list_events`, `get_event_status`, `list_templates`, `get_template`, `list_broadcasts`, `get_broadcast`, `list_broadcast_runs`, `get_broadcast_metrics`, `list_segments`, `get_segment`, `count_segment`, `list_segment_contacts`, `list_domains`, `get_domain`, `list_senders`, `list_topics`, `get_topic`, `list_suppressions`, `list_webhooks`, `get_webhook`, `list_workflows`, `get_workflow`, `list_workflow_runs`, `get_workflow_run`.
- Additive writes (`destructiveHint` false): `create_record`, `cancel_record_deletion`, `create_segment`, `create_suppression`, `batch_create_suppressions`, `pause_workflow`, and, open-world because they start automations or post outside the workspace, `fire_event`, `fire_events_batch`, `create_webhook`, `trigger_workflow`.
- Destructive: `upsert_record` and `update_record` (they overwrite values), `delete_record`, `delete_segment`, `delete_suppression` and `batch_delete_suppressions` (they allow sending again), `update_webhook`, `delete_webhook`, `rotate_webhook_secret`, `update_broadcast`, and, open-world, `send_template` and `send_broadcast` (email that cannot be recalled) and `unpause_workflow` (it resumes sending).
- `idempotentHint` is false for `create_record`, `upsert_record`, `update_record` (a repeated write fires record triggers again), `create_segment`, `create_webhook`, `rotate_webhook_secret`, `trigger_workflow`, `send_template` and `send_broadcast`, and true for every other tool.

The OpenAPI `x-maxclicks` registry holds the same annotations per operation, and `check-parity` fails on any difference.

Conventions:

- Tool inputs are zod schemas mirroring the SDK's typed inputs. `schema` (id or slug) and record ids are explicit arguments.
- A tool whose operation accepts `Idempotency-Key` takes `idempotencyKey`, generates one when it is omitted, and returns it with the result and with an error, so a retry after a timeout reuses it.
- Errors: SDK calls throw `MaxclicksError`; each tool returns a structured error with `status`, `code`, `type`, `message`, `requestId` (from the body, else the `X-Request-Id` header) and the API's `issues` and `approval` detail, never a raw stack.
- Warnings the API returns (the body's `warnings`, or the warning header) are appended to the result as a second text block.
- Pagination: read tools accept `limit` and `offset` (or a cursor for events) and return one page; large sweeps are the caller's job, one page per call.
- Contacts created without `subscriptions` start unsubscribed; subscribing requires `consent.source`. The record and send descriptions say so.
- The public form, double opt-in, one-click unsubscribe and anonymous identity endpoints have no tools: they are browser or application plumbing, recorded as exclusions in the registry.

## 6. Repository layout

```
maxclicks-mcp/
  src/
    index.ts              entry: arguments, transport choice
    config.ts             the only reader of the environment: URLs and limits
    server.ts             the McpServer, its instructions, and the per-call API client
    apiClient.ts          the SDK client with the reported hint headers
    toolCalls.ts          the tool call context, warnings and per-tool metrics
    auth.ts               bearer extraction, credential checks, rejected-token cache, requester throttle
    metrics.ts            Prometheus registry and collectors
    serverCard.ts         the server card
    normalizeIpAddress.ts
    transports/
      http.ts             Streamable HTTP host: validation, discovery, scope challenge, drain
      sessions.ts         the session store: caps, idle sweep
      stdio.ts            stdio transport
    tools/                one module per resource, plus helpers and shared fields
  scripts/
    check-tools.mjs       titles, annotations, names, wording, versions, card
    check-parity.mjs      tools against the OpenAPI x-maxclicks registry
    listTools.mjs         lists the built server's tools in memory
  discovery/              integrations.json draft, server card copy, directory packets
  server.json             the MCP Registry entry
  Dockerfile              the hosted image (built from the monorepo root)
```

## 7. Milestones

1. Done: API-key server over Streamable HTTP and stdio, every tool over the SDK, `/health`, the server card; published to npm as 2.0.0.
2. Done: OAuth 2.1 (the platform's authorization server plus this server's metadata, challenge and per-request audience check).
3. 2.1.0: hostable (configured authorization server, allowed hosts, session caps and idle expiry, throttled authentication, scope step-up, metrics, drain, an image that builds from the registry or a local tarball), annotated and parity-checked tools, `server.json`.
4. Next: the hosted deploy, the MCP Registry entry and the directory submissions; governed authoring tools as the Public API gains them.

## 8. Open items

- `integrations.json` needs a route on `maxclicks.ai` before integrations.sh can read it.
- One replica holds every session; a second replica needs shared session state or sticky routing.

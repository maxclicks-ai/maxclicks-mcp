# maxclicks MCP Server

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

The official [Model Context Protocol](https://modelcontextprotocol.io) server for the [maxclicks](https://maxclicks.ai) Public API. An MCP client (Claude, ChatGPT, Cursor and others) uses it to read and write contacts and objects, fire events, send prepared templates and broadcasts, manage segments, webhooks and suppressions, and drive workflows in one maxclicks workspace.

It is built on the official [`maxclicks`](https://www.npmjs.com/package/maxclicks) Node SDK; [docs/DESIGN.md](docs/DESIGN.md) describes the architecture, hosting and the tool surface.

## Install

The server is published on npm as [`maxclicks-mcp`](https://www.npmjs.com/package/maxclicks-mcp) and needs Node.js 22 or later. Its listing name in the MCP Registry is `ai.maxclicks/mcp` (`server.json`).

## Connect

### Hosted (Streamable HTTP): sign in with OAuth

The hosted server is `https://mcp.maxclicks.ai/mcp`; `https://mcp.maxclicks.ai/health` answers `{"status":"ok"}` once it is live. Add the URL to a client that supports MCP authorization, such as Claude, ChatGPT, Cursor, VS Code or Claude Code:

```bash
claude mcp add --transport http maxclicks https://mcp.maxclicks.ai/mcp
```

The client meets the server's `401`, finds the authorization server from the protected resource metadata, identifies itself (by its Client ID Metadata Document URL, or by registering) and opens a maxclicks sign-in page. There you pick one workspace and what the client may do: Read, Write, and Admin for suppressions. The client then holds a short-lived access token for this server and renews it on its own. The connection is listed under Settings, Developers, API keys, and deleting it there disconnects the client.

A connection without Admin that calls a suppression tool is answered `403` with `WWW-Authenticate: Bearer error="insufficient_scope", scope="read write admin"`, so a client that supports step-up authorization can ask for Admin.

### Hosted (Streamable HTTP): API key

A client that cannot sign in sends a workspace API key as a bearer token instead:

```
Authorization: Bearer <your_api_key>
```

Create a key at `https://app.maxclicks.ai/space/-/settings/developers`. A key belongs to one workspace and acts with its owner's role there.

### Local (stdio)

```bash
MAXCLICKS_API_KEY='<your_api_key>' npx -y maxclicks-mcp
```

For Claude Desktop and other stdio clients:

```json
{
  "mcpServers": {
    "maxclicks": {
      "command": "npx",
      "args": ["-y", "maxclicks-mcp"],
      "env": { "MAXCLICKS_API_KEY": "<your_api_key>" }
    }
  }
}
```

### Self-hosted HTTP

`npx -y maxclicks-mcp --http --host 127.0.0.1` serves `http://127.0.0.1:7004/mcp`. Set `MCP_PUBLIC_URL` to the URL clients use (an OAuth token must have been issued for exactly that URL), `MAXCLICKS_BASE_URL` to the API, and `MCP_AUTHORIZATION_SERVER_URL` to the origin of the authorization server, which the server publishes in its metadata and never derives from the API URL. For local development against the platform:

```bash
MCP_PUBLIC_URL=http://localhost:7004/mcp \
MAXCLICKS_BASE_URL=http://localhost:7002/v1 \
MCP_AUTHORIZATION_SERVER_URL=http://localhost:7002 \
node build/index.js --http --host 127.0.0.1
```

`.env.sample` lists every variable: allowed `Host` names, trusted proxy addresses, session limits, credential caching and drain time.

## Tools

The server registers 55 tools. Every tool has a title and all four MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`); `npm run check:tools` fails a build that lacks them.

| Group | Read-only | Additive writes | Destructive |
| --- | --- | --- | --- |
| Meta | `whoami` | | |
| Schemas and attributes | `list_schemas`, `get_schema`, `list_attributes` | | |
| Records | `list_records`, `get_record`, `get_record_deletion`, `get_contact_audit_trail` | `create_record`, `cancel_record_deletion` | `upsert_record`, `update_record`, `delete_record` |
| Events | `list_events`, `get_event_status` | `fire_event`, `fire_events_batch` | |
| Templates | `list_templates`, `get_template` | | `send_template` |
| Broadcasts | `list_broadcasts`, `get_broadcast`, `list_broadcast_runs`, `get_broadcast_metrics` | | `update_broadcast`, `send_broadcast` |
| Segments | `list_segments`, `get_segment`, `count_segment`, `list_segment_contacts` | `create_segment` | `delete_segment` |
| Sending setup | `list_domains`, `get_domain`, `list_senders`, `list_topics`, `get_topic` | | |
| Suppressions (Admin) | `list_suppressions` | `create_suppression`, `batch_create_suppressions` | `delete_suppression`, `batch_delete_suppressions` |
| Webhooks | `list_webhooks`, `get_webhook` | `create_webhook` | `update_webhook`, `delete_webhook`, `rotate_webhook_secret` |
| Workflows | `list_workflows`, `get_workflow`, `list_workflow_runs`, `get_workflow_run` | `trigger_workflow`, `pause_workflow` | `unpause_workflow` |

Annotations are hints for the client, not a permission system: the API enforces the key's or the connection's permissions on every call.

- Start with `list_schemas` and `list_attributes`. Schemas, attributes, templates, domains, senders and topics are read here and authored in the maxclicks app.
- A contact created without `subscriptions` starts unsubscribed. Subscribing one (`subscriptions: ["email"]`) requires `consent` with at least `source`, where and how the person agreed; without it the call fails with `consent_source_required`. This applies to `create_record`, `upsert_record`, `update_record` and the contact data of `send_template`.
- The tools whose API operation accepts `Idempotency-Key` take an optional `idempotencyKey`, generate one when it is omitted and return it, also with an error. To retry a call that failed or timed out, call again with the same key, so the change is applied once.
- A failed call returns `error` with `status`, `code`, `type`, `message`, `requestId` (quote it to maxclicks support), `issues` and `approval`. Warnings the API returns are appended to a successful result.
- `send_template` and `send_broadcast` email real people; sent email cannot be recalled.

## Hosting

The Streamable HTTP transport authenticates every request, including those inside a session, and binds a session to the key or connection that opened it.

- Sessions live in memory, so the hosted server runs as one replica. Their number is capped in total and per credential, and a session idle past the limit is closed; a closed session's id answers `404`, which tells the client to initialize a new one.
- A credential is verified with `GET /v1/me` and remembered for a minute (never past an OAuth token's expiry). A rejected token is remembered by its hash, and one client address may cause only a bounded number of rejected checks per window before it is answered `429`. Behind a proxy, `CF-Connecting-IP` names the client only when the peer is listed in `MCP_TRUSTED_PROXY_ADDRESSES`.
- The `Host` header must be one of `MCP_ALLOWED_HOSTS` (DNS rebinding protection), on every path.
- `GET /health` answers liveness, and `GET /metrics` serves Prometheus metrics (requests, tool calls by tool and outcome, sessions, authentication failures, upstream API errors). Keep `/metrics` on the private network.
- On `SIGTERM` the server stops taking requests, lets the ones in progress finish within `MCP_DRAIN_MILLISECONDS`, then exits.
- Each API call reports `X-Maxclicks-Client`, `X-Maxclicks-Agent-Session` (the MCP session), `X-Maxclicks-Agent-Client` (the client's name and version) and `X-Maxclicks-Tool`. The API records them as reported and never authorizes by them.

The image builds from the monorepo root (see the header of `Dockerfile`): `MCP_PACKAGE_SOURCE=registry` installs the published version, `MCP_PACKAGE_SOURCE=local` the tarball `npm pack` writes from this checkout.

## Development

```bash
npm ci                 # installs the published maxclicks SDK from the lockfile
npm run check          # type check
npm run build          # compile to build/
npm run check:tools    # titles, annotations, names, wording and versions of the built server
npm run check:parity   # the built tools against the x-maxclicks registry in ../maxclicks-openapi/openapi.yaml
npm run start          # stdio; requires MAXCLICKS_API_KEY
npm run inspector      # the MCP inspector
```

`npm run sdk:link` builds and installs a sibling `../maxclicks-node` checkout instead of the published SDK, without changing the manifest or the lockfile; use it to check against an unreleased SDK. [RELEASING.md](RELEASING.md) lists the release steps.

## License

MIT

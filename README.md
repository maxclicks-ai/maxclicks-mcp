# maxclicks MCP Server

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

The official [Model Context Protocol](https://modelcontextprotocol.io) server for the [maxclicks](https://maxclicks.ai) Public API. An MCP client (Claude, ChatGPT, Cursor and others) uses it to read and write contacts and objects (one at a time or 500 per call), shape the data model (schemas and attributes), fire events, send and stop prepared templates and broadcasts, preview and manage segments, webhooks and suppressions, and drive workflows in one maxclicks workspace.

It is built on the official [`maxclicks`](https://www.npmjs.com/package/maxclicks) Node SDK; [docs/DESIGN.md](docs/DESIGN.md) describes the architecture, hosting and the tool surface.

## Install

The server is published on npm as [`maxclicks-mcp`](https://www.npmjs.com/package/maxclicks-mcp) and needs Node.js 22 or later. Its listing name in the MCP Registry is `ai.maxclicks/mcp` (`server.json`).

## Connect

### Hosted (Streamable HTTP): sign in with OAuth

The hosted server is `https://mcp.maxclicks.ai/mcp`; `https://mcp.maxclicks.ai/health` answers `{"status":"ok"}` once it is live. Add the URL to a client that supports MCP authorization, such as Claude, ChatGPT, Cursor, VS Code or Claude Code:

```bash
claude mcp add --transport http maxclicks https://mcp.maxclicks.ai/mcp
```

The client meets the server's `401`, finds the authorization server from the protected resource metadata, identifies itself (by its Client ID Metadata Document URL, or by registering) and opens a maxclicks sign-in page. There you pick one workspace and what the client may do: Read, Write, and Admin for suppressions, erasure and API keys. The client then holds a short-lived access token for this server and renews it on its own. The connection is listed under Settings, Developers, API keys, and deleting it there disconnects the client.

A connection without Admin that calls an Admin tool (the suppression tools, `erase_contacts_by_email` and the API key tools) is answered `403` with `WWW-Authenticate: Bearer error="insufficient_scope", scope="read write admin"`, so a client that supports step-up authorization can ask for Admin.

### Hosted (Streamable HTTP): API key

A client that cannot sign in sends a workspace API key as a bearer token instead:

```
Authorization: Bearer <your_api_key>
```

Create a key at `https://app.maxclicks.ai/space/-/settings/developers`. A key belongs to one workspace and holds scopes: read always, write unless left out, and admin only when granted, each within its owner's role there. It may expire; `whoami` shows its scopes and expiry.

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

Every tool has a title and all four MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`); `npm run check:tools` fails a build that lacks them.

| Group | Read-only | Additive writes | Destructive |
| --- | --- | --- | --- |
| Meta | `whoami` | | |
| Schemas and attributes | `list_schemas`, `get_schema`, `list_schema_usages`, `list_attributes`, `get_attribute`, `list_attribute_usages` | `create_schema`, `create_attribute` | `update_schema`, `update_attribute`, `delete_attribute` |
| Records | `list_records`, `get_record`, `get_record_deletion`, `get_contact_audit_trail` | `create_record`, `cancel_record_deletion` | `upsert_record`, `upsert_records_batch`, `update_record`, `delete_record` |
| Contacts | `find_contacts_by_email` | | `erase_contacts_by_email` (Admin) |
| Emails | `get_email`, `list_emails`, `list_email_events` | | |
| Events | `list_events`, `get_event_status` | `fire_event`, `fire_events_batch` | |
| Templates | `list_templates`, `get_template`, `get_template_generation` | `create_template`, `preview_template`, `generate_template` | `update_template`, `refine_template`, `cancel_template_generation`, `delete_template`, `send_template` |
| Broadcasts | `list_broadcasts`, `get_broadcast`, `get_broadcast_email`, `list_broadcast_runs`, `get_broadcast_metrics`, `get_broadcast_lift`, `estimate_broadcast_cost` | `create_broadcast`, `preview_broadcast` | `update_broadcast_email`, `delete_broadcast`, `update_broadcast`, `send_broadcast`, `stop_broadcast` |
| Segments | `list_segments`, `get_segment`, `count_segment`, `list_segment_contacts` | `preview_segment`, `create_segment` | `update_segment`, `delete_segment` |
| Sending setup | `get_setup_status`, `list_domains`, `get_domain`, `get_sending_health`, `list_senders`, `list_topics`, `get_topic` | `create_domain`, `verify_domain`, `create_sender`, `create_topic` | |
| Suppressions (Admin) | `list_suppressions` | `create_suppression`, `batch_create_suppressions` | `delete_suppression`, `batch_delete_suppressions` |
| Webhooks | `list_webhooks`, `get_webhook` | `create_webhook` | `update_webhook`, `delete_webhook`, `rotate_webhook_secret` |
| Workflows | `list_workflows`, `get_workflow`, `get_workflow_draft`, `get_workflow_step_email`, `list_workflow_runs`, `get_workflow_run`, `get_workflow_lift` | `create_workflow`, `add_workflow_step`, `link_workflow_steps`, `preview_workflow_step_email`, `publish_workflow`, `trigger_workflow`, `pause_workflow` | `delete_workflow_step`, `refine_workflow_step`, `unlink_workflow_steps`, `update_workflow_step_email`, `delete_workflow`, `unpause_workflow` |

| API keys (Admin) | `list_api_keys`, `get_api_key` | | `update_api_key`, `revoke_api_key` |
| Activity log | `list_audit_entries`, `get_audit_entry` | | |
| Pricing | `get_pricing` | | |
| Platform status | `get_platform_status` | | |

Annotations are hints for the client, not a permission system: the API enforces the key's or the connection's permissions on every call.

- Start with `list_schemas` and `list_attributes`. `create_schema` and `create_attribute` add to the data model; `update_attribute` and `delete_attribute` follow the app's definition-change rules, so read `list_attribute_usages` first: an attribute in use refuses a conversion or a deletion with `entity_in_use`. A schema is deleted, and an aggregate attribute created, only in the app.
- Templates, broadcasts and workflows are authored here. `create_template`, `update_template`, `create_broadcast`, `update_broadcast_email` and `update_workflow_step_email` write raw MJML or HTML content; a content change needs the `contentRevision` you last read as `ifContentRevision`, and `sampleData` must be made up. `transactional` is only for messages the recipient needs whatever their consent (a receipt, a password reset): a transactional email reaches contacts who unsubscribed or complained and suppressed addresses, erasure stops included; only bounces stop it. Only a member adds a CC or BCC address, in the app, and the reads return them. `preview_template`, `preview_broadcast` and `preview_workflow_step_email` render real recipients and report eligibility and cost, writing nothing; with `judge` they run the claim check. A workflow is drafted one step at a time (`create_workflow`, `add_workflow_step`, `link_workflow_steps`, `refine_workflow_step`), read back with `get_workflow_draft`, and `publish_workflow` always asks a member. `send_template` refuses a critical claim with `template_send_unsupported_claim` naming it, answers `template_quality_hold` for AI content that made one until the template is edited, and asks a member for a flagged message.
- `generate_template` designs a new template from requirements and `refine_template` changes an existing one in place (a live edit, like `update_template`). A generation is a job: the tool waits for it inside the call, up to a bound below 100 seconds (`MCP_TEMPLATE_GENERATION_WAIT_MILLISECONDS`, 75 seconds by default), sending progress notifications when the client asks for them, and returns the generation with a small thumbnail as image content; past the bound it returns the generation with `finished: false`, to read later with `get_template_generation` or stop with `cancel_template_generation`. No person is asked during a generation, it reads no record values, and it uses AI credits; a workspace runs two at a time (`template_generation_limit`). A generation whose sample data fails three times in a row stops trying and completes with the template it saved, and its `warnings` hold `template_sample_data_missing` while that template has no sample data.
- A person signs up, creates the workspace and approves the connection in the app; no tool creates a workspace. `get_setup_status` then names the next step and says whether the workspace is ready to send. `create_domain` adds the person's work-email domain or a subdomain of it, and only those (`domain_outside_work_email`; a member adds any other in the app), and returns the DNS records to publish; a workspace holds 20 domains and at most 3 unverified ones added this way, and one left unverified for 14 days is released. `verify_domain` checks the records and verifies the domain once its own DKIM records resolve. `create_sender` and `create_topic` finish the setup.
- `update_broadcast`'s `holdout` and `conversion`, or a send step's refinement, hold out a share of the recipients and name the native event to compare on; `get_broadcast_lift` and `get_workflow_lift` read the result, whose `summary` never claims a lift whose interval includes zero. `whoami` shows the workspace's default holdout share (`space.defaultHoldout`), which only a workspace Admin sets, in the app.
- `get_sending_health` reads the complaint and bounce rates against the thresholds, as fractions, the open reputation holds and each domain's warm-up ramp. While a hold is open, every broadcast pauses whatever its `transactional` flag and a marketing `send_template` answers `sending_paused`; only a workspace Admin releases a hold, in the app, and no tool can. A domain still warming up answers `domain_ramp_limit` with a time to send again with the same key; the warm-up limit belongs to the registrable domain, shared by its subdomains and every workspace. Before the first domain is verified, a workspace with no credits previews on a free dry-run allowance, which each preview's `funding` reports.
- API and MCP calls carry no per-call fee; you pay for what they do (renders, previews, sends), within your keys' daily caps. `get_pricing` reads the price list (the plan, contact packs, email overage and the render rate card) and `pricingMode`: until a flat price per render is published it is `cost plus`, every render price is `null` and each AI generation is billed at its cost times `costMultiplier`. `estimate_broadcast_cost` computes what sending a broadcast would cost and need without rendering anything or reading a contact's record; it counts renders from the audience as a maximum, and `cost.maximumTotalCredits` is `null` under cost plus for content that renders per recipient. Under a flat price, a workspace whose failed renders reached today's ceiling answers `render_failure_budget_exhausted` to `send_template` until 00:00 UTC.
- `preview_segment` shows what a condition matches (a count and sample contact ids) without saving it; `create_segment` and `update_segment` commit its `proposal` exactly. A condition change on a segment in use answers `segment_in_use`.
- `upsert_records_batch` writes up to 500 records per call for a migration; each record gets its own result, and a retry with the same `idempotencyKey` writes nothing twice. `stop_broadcast` stops a send.
- Each connection has two daily caps, AI spend and sends, shown by `whoami`. A call over one answers `api_key_ai_spend_cap_reached` or `api_key_send_cap_reached` with `error.resetsAt`, at once: tell the user, because only a workspace Admin raises a cap, in the app. `delete_suppression` and `batch_delete_suppressions` remove only manual suppressions; a member lifts a legal one in the app.
- `list_records` filters by email, phone, userId, tags, subscription and created or updated time. Offset pages stop at 10,000 rows; `pagination: "cursor"` pages by cursor with no cap, and so does `list_segment_contacts`. `find_contacts_by_email` looks a person up in every contact schema without writing anything.
- `erase_contacts_by_email` erases everyone with the given addresses for a privacy request (Admin). Each address first gets an erasure stop that stops marketing email to it (a transactional email is stopped only by bounces) and that only a workspace Admin in the app removes. Follow its `operation` with `get_record_deletion`.
- `get_email`, `list_emails` and `list_email_events` read what happened to an email after `send_template`, a workflow or a broadcast: dispatch, delivery, bounces, opens and clicks. They never return its subject, body, provider text, a recipient's IP address or user agent, or a link's query string.
- A contact created without `subscriptions` starts unsubscribed. Subscribing one (`subscriptions: ["email"]`) requires `consent` with at least `source`, where and how the person agreed; without it the call fails with `consent_source_required`. This applies to `create_record`, `upsert_record`, `update_record` and the contact data of `send_template`.
- The tools whose API operation accepts `Idempotency-Key` take an optional `idempotencyKey`, generate one when it is omitted and return it, also with an error. To retry a call that failed or timed out, call again with the same key, so the change is applied once.
- A failed call returns `error` with `status`, `code`, `type`, `message`, `requestId` (quote it to maxclicks support), `issues`. Warnings the API returns are appended to a successful result.
- `send_template` and `send_broadcast` email real people; sent email cannot be recalled.
- A send, publish, resume or webhook activation can take effect immediately. Use a draft or preview to inspect the result first. Retry an operation with the same idempotency key and input.
- No tool creates an API key, because the secret would land in the model's transcript: create keys in the app, the CLI or the Node SDK. `update_api_key` only narrows a key, and `revoke_api_key` also revokes the keys it created.
- `list_audit_entries` reads the workspace's activity log, `apiKeyId: "me"` for this connection's own entries. `list_broadcast_runs` shows failed recipients, which a person retries in the app ("Retry recipients"); no tool retries them. `get_platform_status` reads the platform's public send status.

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

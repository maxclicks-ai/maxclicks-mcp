# Discovery manifests and directory packets

Review copies of the metadata that lists maxclicks in MCP registries and directories, and the submission packets for the Claude and ChatGPT directories.

## Where each document is served

| Document | Served by | Public URL | State |
| --- | --- | --- | --- |
| `mcp/server-card.json` | this server, built from `src/serverCard.ts` with its own `MCP_PUBLIC_URL` | `https://mcp.maxclicks.ai/.well-known/mcp/server-card.json` | Served once the hosted server is live |
| the same card | `ops/docs` (`public/.well-known/mcp/server-card.json`) and `ops/landing` (`/.well-known/mcp/server-card.json`) | `https://docs.maxclicks.ai/.well-known/mcp/server-card.json`, `https://maxclicks.ai/.well-known/mcp/server-card.json` | Published with those sites |
| `../server.json` | the MCP Registry, under the name `ai.maxclicks/mcp` | `https://registry.modelcontextprotocol.io` | Published by `mcp-publisher` (RELEASING.md) |
| protected resource metadata (RFC 9728) | this server | `https://mcp.maxclicks.ai/.well-known/oauth-protected-resource/mcp` | Served once the hosted server is live |
| authorization server metadata (RFC 8414) | the API | `https://api.maxclicks.ai/.well-known/oauth-authorization-server` | OAuth is live in the API |
| `integrations.json` | not served yet: `ops/landing` has no route for it | `https://maxclicks.ai/.well-known/integrations.json` | Draft |
| the OpenAPI description | `ops/docs` | `https://docs.maxclicks.ai/api-spec/openapi.json` | Published |

Each must answer strict JSON with an `application/json` content type: an HTML 404 or an error object is rejected by registries.

OAuth is live. A client discovers it from the server's `401`: the challenge names the protected resource metadata, which names the authorization server `https://api.maxclicks.ai`. That server supports PKCE S256, Client ID Metadata Documents and dynamic client registration (RFC 7591), and binds each token to one resource (RFC 8707).

Verify:

```bash
curl -sS https://mcp.maxclicks.ai/.well-known/mcp/server-card.json | jq .
curl -sS https://mcp.maxclicks.ai/.well-known/oauth-protected-resource/mcp | jq .
curl -sS https://api.maxclicks.ai/.well-known/oauth-authorization-server | jq .
curl -sS https://docs.maxclicks.ai/api-spec/openapi.json | jq .info
```

## Directory packets

Drafts for the Claude connectors directory and the ChatGPT app directory. Both review a hosted, OAuth-protected server, so submit after the hosted server and the governance gates are live in production. Fields marked "to supply" need an account, a workspace or a decision first.

### Shared facts

- **Name:** maxclicks
- **One line:** Read and write a maxclicks workspace's contacts and events, and send prepared email.
- **Description:** maxclicks is a workspace for customer data and lifecycle email. This server lets an assistant look up and update contacts and objects, fire product events, build and count segments, send prepared templates and broadcasts, inspect delivery metrics, drive workflows, and manage webhooks and suppressions, in the one workspace the person connects.
- **Server URL:** `https://mcp.maxclicks.ai/mcp` (Streamable HTTP; protocol versions 2025-11-25, 2025-06-18 and 2025-03-26)
- **Authentication:** OAuth 2.1 authorization code with PKCE S256. Authorization server `https://api.maxclicks.ai`, found from the `401` challenge and the protected resource metadata. Clients identify themselves with a Client ID Metadata Document or dynamic client registration; any registered https redirect URI is accepted, matched exactly. Consent is asked on every connection: the person picks one workspace and the permissions (Read, Write, Admin). Access tokens last one hour and refresh tokens rotate. A suppression tool called without Admin is answered `403` with an `insufficient_scope` challenge naming `read write admin`.
- **Icon:** `https://maxclicks.ai/logo-icon.svg` (SVG; supply a PNG at 512 by 512 for directories that require one: to supply)
- **Documentation:** `https://docs.maxclicks.ai/ai/mcp`
- **Privacy policy:** `https://maxclicks.ai/legal/policy`
- **Terms of service:** `https://maxclicks.ai/legal/terms`
- **Support:** `support@maxclicks.ai`, `https://maxclicks.ai/support`
- **Tools:** 55, each with a title and all four annotations. Read-only (32): `whoami`, `list_schemas`, `get_schema`, `list_attributes`, `list_records`, `get_record`, `get_record_deletion`, `get_contact_audit_trail`, `list_events`, `get_event_status`, `list_templates`, `get_template`, `list_broadcasts`, `get_broadcast`, `list_broadcast_runs`, `get_broadcast_metrics`, `list_segments`, `get_segment`, `count_segment`, `list_segment_contacts`, `list_domains`, `get_domain`, `list_senders`, `list_topics`, `get_topic`, `list_suppressions`, `list_webhooks`, `get_webhook`, `list_workflows`, `get_workflow`, `list_workflow_runs`, `get_workflow_run`. Additive writes (10): `create_record`, `cancel_record_deletion`, `fire_event`, `fire_events_batch`, `create_segment`, `create_suppression`, `batch_create_suppressions`, `create_webhook`, `trigger_workflow`, `pause_workflow`. Destructive (13): `upsert_record`, `update_record`, `delete_record`, `send_template`, `update_broadcast`, `send_broadcast`, `delete_segment`, `delete_suppression`, `batch_delete_suppressions`, `update_webhook`, `delete_webhook`, `rotate_webhook_secret`, `unpause_workflow`. Open-world (they reach people or systems outside the workspace): `fire_event`, `fire_events_batch`, `send_template`, `send_broadcast`, `create_webhook`, `trigger_workflow`, `unpause_workflow`.
- **Example prompts:**
  1. "Which workspace is this connected to, and what schemas does it have?"
  2. "Find the contact ada@example.com and show me their consent history."
  3. "How many contacts are in the Trial users segment?"
  4. "Show the delivery metrics of last week's product update broadcast."
  5. "Fire a signed_up event for user 42."

### Reviewer workspace (to supply)

- A production workspace created for review, holding only synthetic data: a contact schema with about 20 fictional contacts on maxclicks-owned addresses, one object schema, one event schema with a few events, one segment, one template whose sender domain is verified, one paused workflow with an incoming-webhook trigger, and one webhook pointed at a maxclicks-owned endpoint.
- A reviewer account with Write and Admin in that workspace only, its sign-in steps (email code), and the account's email for the submission form.
- A note for reviewers: send tools email real inboxes, so send only to the provided test contacts; deleting records is asynchronous and can be cancelled while `canCancel` is true.
- Remove the reviewer account and the workspace after the review.

### Claude connectors directory (to submit)

- Remote MCP server URL, OAuth as above. Claude identifies itself with its client metadata document or registers; its callback is on `claude.ai` and is accepted as a registered https redirect.
- The shared facts above, the reviewer workspace and account, and the example prompts.
- Tool annotations and promotion-free descriptions are checked by `npm run check:tools`.

### ChatGPT app directory (to submit)

- An OpenAI organization verified for app submission (to supply), the app name, icon, description, the privacy policy and support contact above, and the example prompts.
- MCP server URL with OAuth (the same flow, dynamic client registration); the server returns tool results as text content and ships no UI components.
- Each tool's `readOnlyHint`, `destructiveHint` and `openWorldHint` are set as listed above.
- The reviewer workspace and account.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Maxclicks } from 'maxclicks';
import { createApiClient } from './apiClient.js';
import { currentToolCall, observeToolCalls } from './toolCalls.js';
import { registerAllTools } from './tools/index.js';
import { SERVER_NAME, SERVER_TITLE, VERSION } from './version.js';

const INSTRUCTIONS = `These tools work in one maxclicks workspace: the one the API key or OAuth connection belongs to. whoami names it.

A new workspace is set up in this order. A person signs up, creates the workspace and approves this connection in the app; no tool creates a workspace. Then get_setup_status names the next step. create_domain adds the person's work-email domain or a subdomain of it, and only those (a member adds any other domain in the app), and returns the DNS records to publish. verify_domain checks them: a domain verifies only once its own DKIM records resolve, which can take hours, and one added here and left unverified for 14 days is released. create_sender and create_topic finish the setup.

Every record and event belongs to a schema (contact, object or event). Before writing records or firing events, call list_schemas and list_attributes to learn the schemas (by id or slug) and their attribute keys. If an attribute you need is missing, add it with create_attribute (on a schema that has records, as nullable), and create a new schema with create_schema. Before update_attribute or delete_attribute, call list_attribute_usages and show the user what uses it: a change to an attribute in use is refused with entity_in_use. A schema is deleted, and an aggregate attribute created, only in the app.

Records are flat: base fields and custom attribute keys go at the top level. Contacts are identified by id, then userId, then email, then phone; objects by id, then externalId. upsert_record creates or updates; create_record fails on an existing identifier. upsert_records_batch writes up to 500 records per call, each naming an identity, for migrating a list.

A contact created without subscriptions starts unsubscribed. Subscribing a contact requires consent.source, which records where and how the person agreed.

Templates, broadcasts and workflows are authored here. create_template and create_broadcast write email from raw MJML or HTML content; a workflow is drafted one step at a time (create_workflow, add_workflow_step, link_workflow_steps, refine_workflow_step, update_workflow_step_email) and read back with get_workflow_draft. Content changes need the contentRevision you last read as ifContentRevision. sampleData must be made up, never a real person's data. Set transactional only for messages the recipient needs whatever their consent (a receipt, a password reset): a transactional email reaches contacts who unsubscribed or complained and suppressed addresses. Only a member adds a CC or BCC address, in the app.

generate_template designs a new template from requirements, and refine_template changes an existing one in place (a live edit). A generation is an asynchronous job: the tool waits for it up to a bound inside the call, then returns its id while it keeps running, so read it with get_template_generation or stop it with cancel_template_generation. No person is asked during a generation: it proceeds from the requirements and lists what is missing in its report.

Preview before you send: preview_template, preview_broadcast and preview_workflow_step_email render real recipients and report eligibility and cost, writing nothing. Show the user what they return. Before the workspace's first domain is verified, a workspace with no credits previews on a free dry-run allowance: each preview's funding says what paid and what is left, and dry_run_allowance_exhausted means it is used up. Sends always need credits.

Sending is protected. get_sending_health reads the complaint and bounce rates against the thresholds, as fractions, the open holds and each domain's warm-up ramp. A held workspace answers sending_paused to a marketing send_template, and every broadcast pauses (pausedFor reputation): tell the user the hold's reason and that only a workspace member with the Admin permission releases it, in the app; no tool can. Marking an email transactional does not exempt a broadcast from a hold or a ramp. A domain that is still warming up answers domain_ramp_limit with a time: send again with the same idempotencyKey after it, and a broadcast waits on its own until rampWaitUntil. The warm-up limit belongs to the organization's registrable domain (example.com for mail.example.com) and is shared by its subdomains and every workspace that sends from them.

Lift is measured against a holdout. update_broadcast's holdout and conversion, or a send step's refinement, hold out a share of the recipients, sent nothing, and name the native event the two groups are compared on; get_broadcast_lift and get_workflow_lift read the result. Report it from its summary, and never claim a lift whose interval includes zero. A workspace may start new marketing broadcasts with a default holdout share (whoami's space.defaultHoldout), which holds nobody out until the broadcast's conversion event is set; only a workspace Admin changes the default, in the app.

send_template and send_broadcast email real people, and sent email cannot be recalled. stop_broadcast stops a broadcast's send. get_email, list_emails and list_email_events then read what happened to each email (dispatch, delivery, bounces, opens and clicks), never its content.

send_template is checked for claims the recipient's record does not support. template_send_unsupported_claim names each claim in error.issues and sent nothing: tell the user, fix the data or the content, and send with a new idempotencyKey. template_quality_hold means AI-written content made such a claim, and no send of it goes out until the template is edited with update_template.

An explicit request to send, schedule, publish, resume or activate a webhook can take effect immediately. Never turn a draft, preview or planning request into a live action. Respect stops and pauses. Use the same idempotencyKey and arguments to retry the same operation. Verify the saved state and use list_audit_entries to check what happened.

Before create_segment or a condition change with update_segment, call preview_segment and show the user the matching count; then pass its proposal, which commits exactly what was previewed.

API and MCP calls carry no per-call fee; you pay for what they do (renders, previews, sends), within your keys' daily caps. get_pricing reads the price list and the pricing mode in force, and estimate_broadcast_cost computes what sending a broadcast would cost without rendering anything or reading a contact's record. Report a cost as the estimate states it: under cost plus a broadcast that renders per recipient has no maximum, so never present a partial subtotal as its total.

This connection has two daily caps: AI spend and sends (each recipient, CC and BCC copy). A call over one answers api_key_ai_spend_cap_reached or api_key_send_cap_reached with error.resetsAt: tell the user and stop, because retrying before 00:00 UTC fails again, and only a workspace Admin raises a cap, in the app. whoami shows the caps and today's use.

Only a manual suppression can be removed through these tools. A legal suppression is a stop a member placed for no key or connection to lift: if the user asks to remove one, say a workspace member does that in the app, on the contact's page.

find_contacts_by_email looks a person up in every contact schema without writing anything. erase_contacts_by_email erases everyone with the given addresses for a privacy request; it needs the Admin permission and cannot be undone once removal begins.

list_records and list_segment_contacts stop at 10,000 rows when paging by offset; set pagination to cursor to read more.

Tools that accept idempotencyKey return the key they used. To retry such a call after it failed or timed out, call it again with the same idempotencyKey so the change is applied once.

A failed call returns an error with its status, code, message and requestId. Quote the requestId when reporting a problem to maxclicks.`;

/** The credential and agent session a server instance calls the maxclicks API with. */
export interface ApiConnection {
  /** Replaced when the client presents a refreshed token, so tool calls never use an expired one. */
  token: string;
  readonly sessionId: string;
  readonly apiBaseUrl: string;
}

export function buildServer(connection: ApiConnection): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, title: SERVER_TITLE, version: VERSION },
    { instructions: INSTRUCTIONS }
  );

  const client = (): Maxclicks => {
    const call = currentToolCall();
    const agent = server.server.getClientVersion();
    return createApiClient({
      token: connection.token,
      apiBaseUrl: connection.apiBaseUrl,
      hints: {
        agentSession: connection.sessionId,
        agentClient: agent === undefined ? null : `${agent.name}/${agent.version}`,
        tool: call?.tool ?? null,
      },
      onWarning: call === null ? null : (warnings) => call.warnings.push(...warnings),
    });
  };

  registerAllTools(observeToolCalls(server), client);
  return server;
}

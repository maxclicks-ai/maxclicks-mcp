import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runTool } from './helpers.js';
import { cursorField, limitField, readOnlyAnnotations } from './shared.js';

const emailIdField = z
  .string()
  .describe(
    'The email id, for example the `emailId` of send_template, of a workflow run history entry, or of a broadcast run.'
  );

const emailStatusField = z.enum([
  'pending',
  'unconfirmed',
  'failed',
  'sent',
  'rejected',
  'bounced',
  'complained',
  'delivered',
  'opened',
  'clicked',
  'delayed',
]);

const getEmailInput = z.object({ emailId: emailIdField });
const listEmailsInput = z.object({
  contactId: z.string().optional().describe('Only the emails sent to this contact.'),
  recipient: z.string().optional().describe('Only the emails sent to this email address.'),
  originType: z
    .enum(['broadcast', 'template', 'workflow step', 'test'])
    .optional()
    .describe('Only the emails this kind of sender produced; pair it with originId.'),
  originId: z
    .string()
    .optional()
    .describe('With originType, the broadcast, template or workflow id (not a run id).'),
  status: z
    .array(emailStatusField)
    .min(1)
    .optional()
    .describe('Only the emails whose current status is one of these.'),
  createdAfter: z
    .string()
    .optional()
    .describe('Only emails created after this instant (ISO 8601).'),
  createdBefore: z
    .string()
    .optional()
    .describe('Only emails created before this instant (ISO 8601).'),
  cursor: cursorField,
  limit: limitField,
});

export function registerEmailTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'get_email',
    {
      title: 'Get email',
      description:
        "Read what happened to one email: what produced it, whether dispatch accepted or refused it (a stable failure `code` with a fixed message), the provider's acceptance, delivery, bounce (type and enhanced status code), complaint, opens, clicks by link host and path, unsubscribe and each send attempt. Opens are always `machineProne`, since mail privacy proxies open mail automatically, and clicks are not filtered for security scanners. It never returns the subject, the body, provider text, a recipient's IP address or user agent, or a link's query string. An email sent to an address that carries an erasure stop answers email_not_found.",
      inputSchema: getEmailInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().emails.get(args.emailId)))
  );

  server.registerTool(
    'list_emails',
    {
      title: 'List emails',
      description:
        'List emails with their outcomes, newest first, each shaped like get_email. Cursor-paginated: pass `pagination.nextCursor` as `cursor` for the next page. Filters combine with AND.',
      inputSchema: listEmailsInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().emails.list(args)))
  );

  server.registerTool(
    'list_email_events',
    {
      title: 'List email events',
      description:
        "Read one email's timeline, oldest first and at most 200 events: send attempts, deliveries, delays, bounces, complaints, opens, clicks and unsubscribe. Events carry a link as host and path and never an IP address, user agent or diagnostic text.",
      inputSchema: getEmailInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().emails.listEvents(args.emailId)))
  );
}

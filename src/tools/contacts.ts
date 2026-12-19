import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, runIdempotentTool, runTool } from './helpers.js';
import { adminPermissionSentence, readOnlyAnnotations } from './shared.js';

const findContactsByEmailInput = z.object({
  email: z.string().describe('The email address to look up.'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe('The most contacts to return, 1 to 50 (default 50).'),
});

const eraseContactsByEmailInput = z.object({
  emails: z
    .array(z.string())
    .min(1)
    .max(100)
    .describe(
      '1 to 100 email addresses to erase. Put every address of one request in one call: each erasure pauses event intake while it drains.'
    ),
  suppress: z
    .boolean()
    .optional()
    .describe(
      'Whether each address first gets an erasure stop, a legal suppression that stops marketing email to it at once (default true); a transactional email is stopped only by bounces, so send none to an erased address. Keep the default unless the person asked only for their data to be removed.'
    ),
  idempotencyKey: z
    .string()
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/,
      'Use 1 to 128 letters, digits, underscores, periods, colons or hyphens, starting with a letter or digit.'
    )
    .optional()
    .describe(
      'Identifies this erasure. Omit it for a new erasure: one is generated and returned in the result. To recover a result after a failure or timeout, call again with the same emails and the idempotencyKey it returned.'
    ),
});

export function registerContactTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'find_contacts_by_email',
    {
      title: 'Find contacts by email',
      description:
        'Find the contacts with an email address in every contact schema of the workspace, without writing anything (upsert_record would create a missing contact). Each contact carries its `schemaSlug`. Returns at most 50, and an empty list when no contact has the address.',
      inputSchema: findContactsByEmailInput,
      annotations: readOnlyAnnotations,
    },
    (args) =>
      runTool(async () =>
        jsonResult(await client().contacts.findByEmail(args.email, { limit: args.limit }))
      )
  );

  server.registerTool(
    'erase_contacts_by_email',
    {
      title: 'Erase contacts by email',
      description: `Erase every contact with one of these email addresses, in every contact schema, for a privacy request such as a GDPR erasure. This cannot be undone once removal begins. By default each address first gets an erasure stop that stops marketing email to it at once (a transactional email is stopped only by bounces, so send none to an erased address); only a workspace Admin in the maxclicks app can remove that stop. The result has \`operation\`, the record deletion that removes the contacts: follow it with get_record_deletion, and while \`canCancel\` is true cancel_record_deletion stops it. \`matched\` counts the contacts per address, and \`remaining.bareAddressEmailCount\` counts emails sent to those addresses without a contact, which the erasure does not remove. The contacts' consent history is kept as proof of consent, detached and unreadable. More than 1,000 matching contacts fail with erasure_too_large: split the addresses. A deletion already running in the workspace fails with deletion_in_progress: retry later. ${adminPermissionSentence}`,
      inputSchema: eraseContactsByEmailInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runIdempotentTool(args.idempotencyKey, (idempotencyKey) =>
        client().contacts.erase(
          { emails: args.emails, suppress: args.suppress },
          { idempotencyKey }
        )
      )
  );
}

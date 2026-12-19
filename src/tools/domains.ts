import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runIdempotentTool, runTool } from './helpers.js';
import { idempotencyKeyField, pageInput, readOnlyAnnotations } from './shared.js';

const domainInput = z.object({ id: z.string().describe('The domain id.') });
const createDomainInput = z.object({
  name: z
    .string()
    .min(1)
    .describe(
      "The domain name: the work-email domain of the person this connection acts for (whoami's user.email), or a subdomain of it, such as mail.example.com."
    ),
  customReturnPath: z
    .string()
    .optional()
    .describe(
      'The subdomain label that handles bounces (default send). Leave it out unless asked.'
    ),
  idempotencyKey: idempotencyKeyField,
});

export function registerDomainTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'list_domains',
    {
      title: 'List domains',
      description:
        "List the workspace's sending domains, newest first. Items omit DNS records; get_domain returns them.",
      inputSchema: pageInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => pageResult(await client().domains.list(args)))
  );

  server.registerTool(
    'get_domain',
    {
      title: 'Get domain',
      description:
        'Get a sending domain by id, with its DNS records and their live verification status.',
      inputSchema: domainInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().domains.get(args.id)))
  );

  server.registerTool(
    'create_domain',
    {
      title: 'Create domain',
      description:
        'Add a sending domain and return the DNS records to publish at its DNS provider. Only the work-email domain of the person this connection acts for, or a subdomain of it, can be added here: any other name answers domain_outside_work_email, and a member adds it in the app. A workspace holds up to 20 domains (domain_limit_reached) and at most 3 unverified ones added this way (domain_registration_limit); one still unverified 14 days after it was added is released. Show the user the records to publish, then call verify_domain once they are published.',
      inputSchema: createDomainInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => {
      const { idempotencyKey: providedKey, ...parameters } = args;
      return runIdempotentTool(providedKey, (idempotencyKey) =>
        client().domains.create(parameters, { idempotencyKey })
      );
    }
  );

  server.registerTool(
    'verify_domain',
    {
      title: 'Verify domain',
      description:
        "Check a domain's DNS records with the email provider now and return each record's status; the first call starts its verification. The domain is verified (verifiedForSending true) only once its own DKIM records resolve, which starts its warm-up ramp. DNS changes can take up to 72 hours to be seen: when a record is still pending, tell the user and call it again later, which is safe.",
      inputSchema: domainInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => runTool(async () => jsonResult(await client().domains.verify(args.id)))
  );
}

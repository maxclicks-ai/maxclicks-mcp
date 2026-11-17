import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, pageResult, runTool } from './helpers.js';
import { pageInput, readOnlyAnnotations } from './shared.js';

const domainInput = z.object({ id: z.string().describe('The domain id.') });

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
}

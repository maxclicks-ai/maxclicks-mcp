import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, runTool } from './helpers.js';
import { readOnlyAnnotations } from './shared.js';

const platformStatusInput = z.object({
  hours: z
    .number()
    .int()
    .min(1)
    .max(72)
    .optional()
    .describe('How many hours back, ending with the current hour: 1 to 72 (default 24).'),
});

export function registerStatusTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'get_platform_status',
    {
      title: 'Get platform send status',
      description:
        "Read the platform's public send status: every workspace's customer email sends together, per hour, as accepted, errored and deferred, with an error rate. A send the platform's own policy refused, such as to a suppressed address, is not an error. Hours with too few sending workspaces read insufficientVolume. Use it to tell a platform-wide problem from this workspace's own outcomes, which get_email and list_emails read.",
      inputSchema: platformStatusInput,
      annotations: readOnlyAnnotations,
    },
    (args) => runTool(async () => jsonResult(await client().status.getSends(args)))
  );
}

import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, runTool } from './helpers.js';
import { readOnlyAnnotations } from './shared.js';

const sendingHealthInput = z.object({});

export function registerSendingTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'get_sending_health',
    {
      title: 'Get sending health',
      description:
        "Read the workspace's sending health: complaint and hard-bounce rates over the last 24 hours and 7 days against the thresholds that warn and pause, as fractions (0.0008 is 0.08%), how many more complaints the pause threshold allows, the open reputation holds with their reasons, whether the email provider lets the workspace send, and each domain's warm-up ramp (cap today, what remains today, used, next increase). The ramp belongs to the domain's registrable domain (example.com for mail.example.com), shared by every subdomain in every workspace: capToday and remainingToday are shared, and usedLast24Hours is this workspace's own use. Complaints come from the providers' feedback loops, which do not include Gmail. While a hold is open every broadcast pauses, whatever its transactional flag, and a marketing send_template answers sending_paused. Only a workspace Admin releases a hold, in the app under Settings > Sending health; no tool can, so tell the user what the hold says and that an Admin must release it after fixing the cause.",
      inputSchema: sendingHealthInput,
      annotations: readOnlyAnnotations,
    },
    () => runTool(async () => jsonResult(await client().sending.getHealth()))
  );
}

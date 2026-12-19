import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, runTool } from './helpers.js';
import { readOnlyAnnotations } from './shared.js';

const setupStatusInput = z.object({});

export function registerSetupTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'get_setup_status',
    {
      title: 'Get setup status',
      description:
        "Read what the workspace still needs before its first send: each setup item, readyToSend (a verified domain, a sender and a topic, which create_domain, verify_domain, create_sender and create_topic do) and nextStep, the next thing to do. A brand kit is optional and is published in the app.",
      inputSchema: setupStatusInput,
      annotations: readOnlyAnnotations,
    },
    () => runTool(async () => jsonResult(await client().setup.get()))
  );
}

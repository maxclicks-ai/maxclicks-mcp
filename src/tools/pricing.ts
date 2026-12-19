import { z } from 'zod';
import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { jsonResult, runTool } from './helpers.js';
import { readOnlyAnnotations } from './shared.js';

const pricingInput = z.object({});

export function registerPricingTools(server: ToolRegistry, client: () => Maxclicks): void {
  server.registerTool(
    'get_pricing',
    {
      title: 'Get pricing',
      description:
        "Read the price list in force: the plan with its included contacts and emails, contact packs, email overage per 1,000, and the render rate card by tier and authored-body size band, with the models of each tier, the price per 1,000 renders and what a render includes. pricingMode says how renders are billed now: under cost plus every render price is null and each AI generation is billed at its cost times costMultiplier; under flat each accepted render is charged once at its tier and band's price, its corrections and judgments included, and a failed render is not charged. Amounts are in credits. API and MCP calls carry no per-call fee; you pay for what they do (renders, previews, sends), within your keys' daily caps. estimate_broadcast_cost applies it to one broadcast.",
      inputSchema: pricingInput,
      annotations: readOnlyAnnotations,
    },
    () => runTool(async () => jsonResult(await client().pricing.get()))
  );
}

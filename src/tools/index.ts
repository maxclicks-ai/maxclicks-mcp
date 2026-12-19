import type { Maxclicks } from 'maxclicks';
import type { ToolRegistry } from '../toolCalls.js';
import { registerActivityTools } from './activity.js';
import { registerApiKeyTools } from './apiKeys.js';
import { registerApprovalTools } from './approvals.js';
import { registerAttributeTools } from './attributes.js';
import { registerBroadcastTools } from './broadcasts.js';
import { registerContactTools } from './contacts.js';
import { registerDomainTools } from './domains.js';
import { registerEmailTools } from './emails.js';
import { registerEventTools } from './events.js';
import { registerMetaTools } from './meta.js';
import { registerPricingTools } from './pricing.js';
import { registerRecordTools } from './records.js';
import { registerSchemaTools } from './schemas.js';
import { registerSegmentTools } from './segments.js';
import { registerSenderTools } from './senders.js';
import { registerSendingTools } from './sending.js';
import { registerSetupTools } from './setup.js';
import { registerStatusTools } from './status.js';
import { registerSuppressionTools } from './suppressions.js';
import { registerTemplateGenerationTools } from './templateGenerations.js';
import { registerTemplateTools } from './templates.js';
import { registerTopicTools } from './topics.js';
import { registerWebhookTools } from './webhooks.js';
import { registerWorkflowTools } from './workflows.js';

export { adminToolNames } from './shared.js';

const sendGovernanceEnabled: boolean = false;

export function registerAllTools(server: ToolRegistry, client: () => Maxclicks): void {
  registerMetaTools(server, client);
  registerSchemaTools(server, client);
  registerAttributeTools(server, client);
  registerRecordTools(server, client);
  registerContactTools(server, client);
  registerEventTools(server, client);
  registerTemplateTools(server, client);
  registerTemplateGenerationTools(server, client);
  registerSuppressionTools(server, client);
  registerWebhookTools(server, client);
  registerWorkflowTools(server, client);
  registerDomainTools(server, client);
  registerSendingTools(server, client);
  registerSetupTools(server, client);
  registerPricingTools(server, client);
  registerSenderTools(server, client);
  registerTopicTools(server, client);
  registerSegmentTools(server, client);
  registerBroadcastTools(server, client);
  registerEmailTools(server, client);
  if (sendGovernanceEnabled) registerApprovalTools(server, client);
  registerApiKeyTools(server, client);
  registerActivityTools(server, client);
  registerStatusTools(server, client);
}

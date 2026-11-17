import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { listTools } from './listTools.mjs';

const hints = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];

// Directory reviewers reject promotional wording and descriptions that steer a model toward one server.
const promotionalTerms = [
  'best',
  'better than',
  'leading',
  'industry-leading',
  'world-class',
  'powerful',
  'seamless',
  'seamlessly',
  'revolutionary',
  'ultimate',
  'amazing',
  'incredible',
  'awesome',
  'magic',
  'magical',
  'effortless',
  'effortlessly',
  'cutting-edge',
  'state-of-the-art',
  'next-generation',
  'game-changing',
  'unparalleled',
  'unmatched',
  'superior',
  'blazing',
  'supercharge',
  'unleash',
  'innovative',
  'premier',
  'perfect',
  'easiest',
  'fastest',
  'smartest',
  'number one',
  '#1',
  'trusted by',
  'must-have',
  'love',
];
const steeringPatterns = [
  /\balways (use|call|prefer)\b/i,
  /\b(prefer|use|choose) this (tool|server)\b/i,
  /\binstead of (any )?other (tools|servers)\b/i,
  /\b(do not|don't|never) use (any )?other\b/i,
];
const promotionalPatterns = promotionalTerms.map(
  (term) => new RegExp(`(?<![\\w-])${term.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&')}(?![\\w-])`, 'i')
);

const root = new URL('../', import.meta.url);
const readJson = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

const problems = [];
const report = (problem) => problems.push(problem);

function findPromotion(where, text) {
  if (typeof text !== 'string') return;
  for (const pattern of [...promotionalPatterns, ...steeringPatterns]) {
    const match = text.match(pattern);
    if (match) report(`${where} uses promotional or steering wording: "${match[0]}".`);
  }
}

function findSchemaPromotion(where, schema) {
  if (schema === null || typeof schema !== 'object') return;
  if (typeof schema.description === 'string') findPromotion(where, schema.description);
  for (const [key, value] of Object.entries(schema))
    if (key !== 'description') findSchemaPromotion(where, value);
}

const { tools, instructions } = await listTools();
const { adminToolNames } = await import('../build/tools/index.js');
const { buildServerCard } = await import('../build/serverCard.js');
const { config } = await import('../build/config.js');
const { SERVER_NAME, VERSION } = await import('../build/version.js');
const { adminPermissionSentence } = await import('../build/tools/shared.js');

if (tools.length === 0) report('The server registers no tools.');
findPromotion('The server instructions', instructions);

for (const tool of tools) {
  const where = `Tool ${tool.name}`;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(tool.name))
    report(`${where} needs a name of 1 to 64 letters, digits, underscores or hyphens.`);
  if (typeof tool.title !== 'string' || tool.title.trim() === '') report(`${where} has no title.`);
  if (typeof tool.description !== 'string' || tool.description.trim() === '')
    report(`${where} has no description.`);
  for (const hint of hints)
    if (typeof tool.annotations?.[hint] !== 'boolean') report(`${where} does not set ${hint}.`);
  if (tool.annotations?.readOnlyHint === true && tool.annotations?.destructiveHint !== false)
    report(`${where} is read-only, so destructiveHint must be false.`);
  findPromotion(`${where} title`, tool.title);
  findPromotion(`${where} description`, tool.description);
  findSchemaPromotion(`${where} input schema`, tool.inputSchema);
  const requiresAdmin = tool.description?.includes(adminPermissionSentence) === true;
  if (requiresAdmin !== adminToolNames.has(tool.name))
    report(
      `${where} must name the Admin permission in its description exactly when it is in adminToolNames, which drives the scope challenge.`
    );
}
for (const name of adminToolNames)
  if (!tools.some((tool) => tool.name === name))
    report(`adminToolNames lists ${name}, which is not a tool.`);

const packageJson = readJson('package.json');
const serverJson = readJson('server.json');
const discoveryCard = readJson('discovery/mcp/server-card.json');

if (packageJson.name !== SERVER_NAME) report(`package.json name must be ${SERVER_NAME}.`);
if (packageJson.version !== VERSION)
  report(`package.json version ${packageJson.version} differs from src/version.ts ${VERSION}.`);
if (packageJson.mcpName !== serverJson.name)
  report(
    `package.json mcpName ${packageJson.mcpName} differs from server.json name ${serverJson.name}.`
  );
if (serverJson.version !== VERSION)
  report(`server.json version ${serverJson.version} differs from ${VERSION}.`);
for (const registryPackage of serverJson.packages ?? []) {
  if (registryPackage.identifier !== packageJson.name)
    report(`server.json package ${registryPackage.identifier} must be ${packageJson.name}.`);
  if (registryPackage.version !== VERSION)
    report(`server.json package version ${registryPackage.version} differs from ${VERSION}.`);
}
if (typeof serverJson.description !== 'string' || serverJson.description.length > 100)
  report('server.json description must be 1 to 100 characters, the MCP Registry limit.');
findPromotion('server.json description', serverJson.description);
if (serverJson.name !== discoveryCard.name)
  report(
    `server.json name ${serverJson.name} differs from the server card name ${discoveryCard.name}.`
  );
if (!serverJson.remotes?.some((remote) => remote.url === config.productionPublicUrl))
  report(`server.json must list the remote ${config.productionPublicUrl}.`);
if (!isDeepStrictEqual(discoveryCard, buildServerCard(config.productionPublicUrl)))
  report(
    'discovery/mcp/server-card.json differs from the card the server serves at the production URL; regenerate it from src/serverCard.ts.'
  );

if (problems.length > 0) {
  console.error(`check-tools found ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

const readOnly = tools.filter((tool) => tool.annotations.readOnlyHint).length;
const destructive = tools.filter((tool) => tool.annotations.destructiveHint).length;
console.log(
  `check-tools: ${tools.length} tools (${readOnly} read-only, ${destructive} destructive), each titled and annotated; no promotional wording; versions ${VERSION} agree.`
);

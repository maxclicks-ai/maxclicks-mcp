import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { listTools } from './listTools.mjs';

const hints = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];
const methods = ['get', 'put', 'post', 'patch', 'delete'];

const specPath = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL('../../maxclicks-openapi/openapi.yaml', import.meta.url));
const spec = parse(readFileSync(specPath, 'utf8'));

const problems = [];
const report = (problem) => problems.push(problem);

const resolveReference = (value) =>
  typeof value?.$ref === 'string' && value.$ref.startsWith('#/')
    ? value.$ref
        .slice(2)
        .split('/')
        .reduce((node, key) => node?.[key], spec)
    : value;
const camelCase = (name) => name.replace(/[_-]([a-z])/g, (_match, letter) => letter.toUpperCase());

/**
 * Tools that serve an operation beside its registry tool, from the registry's compositeTools, each with the
 * operation, its annotations and the reason; every other tool maps to exactly one operation.
 */
const compositeTools = new Map(Object.entries(spec['x-maxclicks-registry']?.compositeTools ?? {}));

const { tools } = await listTools();
const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));
const operationsById = new Map();
for (const [path, item] of Object.entries(spec.paths ?? {}))
  for (const method of methods)
    if (item?.[method]?.operationId)
      operationsById.set(item[method].operationId, { path, method, item, operation: item[method] });
const operationsByTool = new Map();
let operationCount = 0;

for (const [path, item] of Object.entries(spec.paths ?? {}))
  for (const method of methods) {
    const operation = item?.[method];
    if (!operation?.operationId) continue;
    operationCount++;
    const label = `${operation.operationId} (${method.toUpperCase()} ${path})`;
    const registry = operation['x-maxclicks'];
    if (registry === undefined || registry === null) {
      report(`${label} has no x-maxclicks registry entry.`);
      continue;
    }

    if (registry.mcp === null) {
      if (typeof registry.exclusion !== 'string' || registry.exclusion.trim() === '')
        report(`${label} has no MCP tool and no exclusion sentence.`);
      continue;
    }

    const tool = toolsByName.get(registry.mcp);
    if (tool === undefined) {
      report(`${label} names the MCP tool ${registry.mcp}, which the server does not register.`);
      continue;
    }
    operationsByTool.set(tool.name, [...(operationsByTool.get(tool.name) ?? []), label]);

    for (const hint of hints)
      if (registry.mcpAnnotations?.[hint] !== tool.annotations?.[hint])
        report(
          `${label}: x-maxclicks.mcpAnnotations.${hint} is ${registry.mcpAnnotations?.[hint]}, but ${tool.name} declares ${tool.annotations?.[hint]}.`
        );

    const inputs = tool.inputSchema?.properties ?? {};
    const parameters = [...(item.parameters ?? []), ...(operation.parameters ?? [])].map(
      resolveReference
    );
    for (const parameter of parameters) {
      if (parameter?.in === 'header' && parameter.name.toLowerCase() === 'idempotency-key') {
        if (inputs.idempotencyKey === undefined)
          report(`${label} accepts Idempotency-Key, but ${tool.name} has no idempotencyKey input.`);
      } else if (parameter?.in === 'query' && inputs[camelCase(parameter.name)] === undefined)
        report(
          `${label} reads the query parameter ${parameter.name}, but ${tool.name} has no ${camelCase(parameter.name)} input.`
        );
    }
  }

for (const [name, composite] of compositeTools) {
  const tool = toolsByName.get(name);
  if (tool === undefined) {
    report(`compositeTools lists ${name}, which the server does not register.`);
    continue;
  }
  if (typeof composite?.reason !== 'string' || composite.reason.trim() === '')
    report(`compositeTools lists ${name} without a reason.`);
  const target = operationsById.get(composite?.operation);
  if (target === undefined) {
    report(`compositeTools lists ${name} for ${composite?.operation}, which is not an operation.`);
    continue;
  }
  for (const hint of hints)
    if (composite.mcpAnnotations?.[hint] !== tool.annotations?.[hint])
      report(
        `compositeTools.${name}.mcpAnnotations.${hint} is ${composite.mcpAnnotations?.[hint]}, but ${name} declares ${tool.annotations?.[hint]}.`
      );
  const keyed = [...(target.item.parameters ?? []), ...(target.operation.parameters ?? [])]
    .map(resolveReference)
    .some(
      (parameter) =>
        parameter?.in === 'header' && parameter.name.toLowerCase() === 'idempotency-key'
    );
  if (keyed && tool.inputSchema?.properties?.idempotencyKey === undefined)
    report(
      `${composite.operation} accepts Idempotency-Key, but ${name} has no idempotencyKey input.`
    );
}

for (const tool of tools) {
  const operations = operationsByTool.get(tool.name) ?? [];
  if (compositeTools.has(tool.name)) {
    if (operations.length > 0)
      report(
        `The MCP tool ${tool.name} is a composite tool but an x-maxclicks.mcp names it; remove it from compositeTools.`
      );
    continue;
  }
  if (operations.length === 0)
    report(
      `The MCP tool ${tool.name} maps to no operation; name it in an x-maxclicks.mcp or list it as a composite tool.`
    );
  if (operations.length > 1)
    report(
      `The MCP tool ${tool.name} is named by ${operations.join(', ')}; list it as a composite tool.`
    );
}

if (problems.length > 0) {
  console.error(`check-parity found ${problems.length} problem(s) against ${specPath}:`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

console.log(
  `check-parity: ${operationCount} operations and ${tools.length} tools agree with ${specPath} (registry, annotations, idempotency keys, query parameters).`
);

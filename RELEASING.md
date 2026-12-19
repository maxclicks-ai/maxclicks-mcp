# Releasing maxclicks-mcp

The npm package, the MCP Registry entry, the hosted image and the published server cards carry one version. A release changes it in each of these places:

- `package.json` (`version`) and `package-lock.json` (`npm install --package-lock-only --ignore-scripts`);
- `src/version.ts` (`VERSION`);
- `server.json` (`version`, and `packages[0].version`);
- `discovery/mcp/server-card.json`, regenerated from `src/serverCard.ts` after a build;
- outside this repository: `ops/docs/public/.well-known/mcp/server-card.json` (equal to the discovery card), `MCP_SERVER_VERSION` in `ops/landing/src/lib/agentDiscovery.ts`, and the `MCP_PACKAGE_VERSION` that the hosted deploy pins.

`npm run check:tools` fails when the first four disagree or when a tool lacks its title or an annotation.

The `files` field of `package.json` leaves out names that end in a space and a digit (`http 2.js`): a working tree synced by iCloud gets such conflict copies, and they must never ship.

## Verify

```sh
npm ci
npm run check
npm run build
npm run check:tools
npm run check:parity    # needs ../maxclicks-openapi/openapi.yaml with its x-maxclicks registry
```

When the release depends on an unpublished SDK change, run `npm run sdk:link` first, then `node ../maxclicks-node/scripts/verify-release-artifacts.mjs` as `../maxclicks-node/RELEASING.md` describes. Publish the SDK before this package, then record its registry entry in `package-lock.json`.

The contact lookup and erasure tools, the sending health and template generation tools, the email outcome tools, the approval, API key and activity log tools, `get_platform_status`, the schema and attribute write tools, `preview_segment`, `update_segment`, `upsert_records_batch`, `stop_broadcast`, the template, broadcast and workflow authoring tools, the setup tools and the lift tools call SDK methods that `maxclicks` 1.2.0 adds (`contacts`, `emails.get`, `emails.list`, `emails.listEvents`, cursor paging, `approvals`, `approvalPolicy`, `apiKeys`, `auditEntries`, `status`, `schemas.create|update|usages`, `attributes.create|get|update|delete|usages`, `segments.preview|update`, `records.batchUpsert`, `broadcasts.stop`, `templates.create|update|preview|delete`, `broadcasts.create|getEmail|updateEmail|preview|delete`, the twelve workflow draft and publish methods, `sending.getHealth`, `templates.generate|getGeneration|cancelGeneration`, `domains.create|verify`, `senders.create`, `topics.create`, `setup.get`, `broadcasts.getLift`, `workflows.getLift` and the plan fields of `broadcasts.update`), and every tool relies on 1.2.0 returning a cap refusal at once (`MaxclicksSpendCapError`) instead of sleeping its `Retry-After`. Until 1.2.0 is published, build and check this package after `npm run sdk:link`, not from the lockfile's 1.1.0. When it is published, raise the `maxclicks` range in `package.json` to `^1.2.0` in the same change that records it in `package-lock.json`, so no install can pair this server with an older client.

## Publish to npm

Push the tag `v<version>` (or `v<version>-canary.<n>`). `.github/workflows/publish-mcp.yml` checks that the tag names the package version, type checks, builds, runs `check-tools`, and publishes with npm provenance. Provenance needs the `id-token: write` permission the workflow has, a public source repository, and the `NPM_TOKEN` secret (or npm trusted publishing configured for this workflow). A tarball published by hand carries no provenance.

## Publish to the MCP Registry

`server.json` follows the registry schema named in its `$schema`. The `ai.maxclicks/*` namespace is proven with DNS: publish the public key as a TXT record on `maxclicks.ai`, then, after the npm version is live (the registry reads `mcpName` from it):

```sh
mcp-publisher login dns --domain maxclicks.ai --private-key <the matching private key>
mcp-publisher publish
```

## Build the hosted image

From the monorepo root, after publication:

```sh
docker build -f maxclicks-mcp/Dockerfile --build-arg MCP_PACKAGE_VERSION=<version> -t maxclicks/maxclicks-mcp:<version> .
```

Before publication (local builds and stage rehearsal), pack the working tree and build from the tarball:

```sh
(cd maxclicks-mcp && npm pack)
docker build -f maxclicks-mcp/Dockerfile --build-arg MCP_PACKAGE_SOURCE=local --build-arg MCP_PACKAGE_VERSION=<version> -t maxclicks/maxclicks-mcp:local .
```

The container listens on 7004 and needs `MCP_PUBLIC_URL`, `MAXCLICKS_BASE_URL`, `MCP_AUTHORIZATION_SERVER_URL`, `MCP_ALLOWED_HOSTS` and `MCP_TRUSTED_PROXY_ADDRESSES` for its host (`.env.sample`). Smoke a running server with `node server/test/mcp/hostedSmoke.mjs <its /mcp URL>` from a monorepo checkout (local test tooling, not committed), which checks the discovery documents and, given credentials, a session with `tools/list`, `whoami` and `list_templates`.

# syntax=docker/dockerfile:1
# The hosted maxclicks MCP server. Build from the monorepo root:
#   registry (production): installs the published maxclicks-mcp@MCP_PACKAGE_VERSION from npm.
#     docker build -f maxclicks-mcp/Dockerfile --build-arg MCP_PACKAGE_VERSION=2.1.0 .
#   local (local builds and stage rehearsal before publication): installs the tarball that
#   `npm pack` writes to maxclicks-mcp/maxclicks-mcp-<version>.tgz from the working tree.
#     (cd maxclicks-mcp && npm pack)
#     docker build -f maxclicks-mcp/Dockerfile --build-arg MCP_PACKAGE_SOURCE=local --build-arg MCP_PACKAGE_VERSION=2.1.0 .
ARG MCP_PACKAGE_SOURCE=registry
ARG MCP_PACKAGE_VERSION=2.1.0

FROM node:22-alpine AS registry-package
ARG MCP_PACKAGE_VERSION
WORKDIR /app
RUN npm install --omit=dev --no-package-lock --no-audit --no-fund "maxclicks-mcp@${MCP_PACKAGE_VERSION}"

FROM node:22-alpine AS local-package
ARG MCP_PACKAGE_VERSION
WORKDIR /app
COPY maxclicks-mcp/maxclicks-mcp-${MCP_PACKAGE_VERSION}.tgz /tmp/maxclicks-mcp.tgz
RUN npm install --omit=dev --no-package-lock --no-audit --no-fund /tmp/maxclicks-mcp.tgz \
    && rm /tmp/maxclicks-mcp.tgz

FROM ${MCP_PACKAGE_SOURCE}-package AS package

FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache dumb-init curl && \
    addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

COPY --from=package --chown=nodejs:nodejs /app/node_modules ./node_modules

USER nodejs

ENV NODE_ENV=production \
    TRANSPORT=http \
    PORT=7004

EXPOSE 7004

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD curl -fsS "http://localhost:${PORT}/health" > /dev/null || exit 1

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "node_modules/maxclicks-mcp/build/index.js"]

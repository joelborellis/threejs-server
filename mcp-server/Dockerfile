# syntax=docker/dockerfile:1
# threejs-mcp: built in the cloud by `az acr build` (deploy/*.ps1 at the repo root); no local
# Docker needed. The build context is this folder (mcp-server/), exported by deploy/config.ps1.
#
# Stage 1 needs Node (npm, tsc, vite) and Bun (`bun build` bundles server.ts and main.ts in the
# package.json build script). Bun's binary is copied from its official image; node:24 matches
# the laptop toolchain and the npm 12 lockfile.
# Stage 2 is Node plus dist/ only: the Bun bundles are self-contained, so no node_modules are
# needed at runtime. server.ts finds dist/mcp-app.html next to dist/server.js.

FROM node:24-bookworm-slim AS build
COPY --from=oven/bun:1.4.4 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json package-lock.json ./
# Install scripts stay on: esbuild and vite fetch their platform binaries on postinstall.
RUN npm ci
COPY . .
# NODE_ENV is unset here on purpose: vite.config.ts emits the minified widget (about 1.4 MB,
# the same as `npm run start:copilot`) unless NODE_ENV=development.
RUN npm run build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3001
WORKDIR /app
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3001
CMD ["node", "dist/index.js"]

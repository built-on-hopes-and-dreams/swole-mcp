# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN npm ci --workspace @swole/api --workspace @swole/shared --include-workspace-root=false --ignore-scripts
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @swole/api

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8000 HOST=0.0.0.0
COPY --from=build --chown=node:node /src/apps/api/dist ./
USER node
EXPOSE 8000
CMD ["node", "--enable-source-maps", "server.js"]

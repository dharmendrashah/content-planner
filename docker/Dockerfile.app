# syntax=docker/dockerfile:1.7
FROM node:22-bookworm-slim AS base
RUN npm install -g pnpm@12.10.1
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/domain/package.json packages/domain/
COPY packages/application/package.json packages/application/
COPY packages/infrastructure/package.json packages/infrastructure/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile

FROM deps AS source
COPY . .
RUN chmod -R a+rX /app

FROM source AS build-web
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @planner/web build

FROM node:22-bookworm-slim AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 MODEL_CACHE_DIR=/models
WORKDIR /app
COPY --from=build-web /app/apps/web/.next/standalone ./
COPY --from=build-web /app/apps/web/.next/static ./apps/web/.next/static
# Next's standalone trace misses onnxruntime-node because @huggingface/transformers loads it dynamically.
# Copy it in and recreate the symlink pnpm would have made, otherwise local embeddings fail in this image.
RUN --mount=from=build-web,source=/app/node_modules/.pnpm,target=/pnpm-store \
    set -e; \
    cp -a /pnpm-store/onnxruntime-node@* /pnpm-store/onnxruntime-common@* /app/node_modules/.pnpm/; \
    for dir in /app/node_modules/.pnpm/@huggingface+transformers@*/node_modules; do \
      target=$(cd /app/node_modules/.pnpm && ls -d onnxruntime-node@* | head -n 1); \
      ln -sfn "../../$target/node_modules/onnxruntime-node" "$dir/onnxruntime-node"; \
    done
RUN mkdir -p /models && chown -R node:node /models /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]

FROM source AS worker
ENV NODE_ENV=production MODEL_CACHE_DIR=/models
RUN mkdir -p /models /app/state && chown -R node:node /models /app/state
USER node
CMD ["pnpm", "--filter", "@planner/worker", "start"]

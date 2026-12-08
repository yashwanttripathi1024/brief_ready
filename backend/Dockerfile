# Build the Fastify API in a locked, reproducible Node LTS environment.
FROM node:24-bookworm-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json ./
COPY src ./src
RUN npm run build
RUN npm prune --omit=dev --no-audit --no-fund

# Minimal, non-root runtime image. The Python classifier is a separate service.
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system briefready \
    && useradd --system --gid briefready --home-dir /app briefready
COPY --from=builder --chown=briefready:briefready /app/package.json ./package.json
COPY --from=builder --chown=briefready:briefready /app/node_modules ./node_modules
COPY --from=builder --chown=briefready:briefready /app/dist ./dist

USER briefready:briefready
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=4s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+ (process.env.PORT||8080) +'/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]

FROM oven/bun:1.5.0 AS bun
FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json bun.lock ./

FROM base AS build
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM base AS production
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 BEEF_DATA_DIR=/data OPENCODE_HOME=/data/opencode
RUN bun install --production --frozen-lockfile && node_modules/.bin/opencode --version && \
    mkdir -p /data/opencode && chown -R node:node /data
COPY --from=build --chown=node:node /app/.next ./.next
COPY public ./public
COPY lib/opencode-plugin ./lib/opencode-plugin
COPY next.config.ts tsconfig.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1))"
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0"]

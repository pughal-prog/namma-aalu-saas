# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @namma-aalu/api...
COPY apps/api apps/api
RUN pnpm --filter @namma-aalu/api build && pnpm prune --prod --filter @namma-aalu/api... || true

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY --from=build /repo/apps/api/drizzle ./apps/api/drizzle
COPY --from=build /repo/apps/api/package.json ./apps/api/
WORKDIR /repo/apps/api
USER node
EXPOSE 4000
# apply pending migrations, then start
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/main.js"]

FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund --maxsockets=8 --fetch-retries=3 --fetch-retry-mintimeout=2000
COPY . .
RUN npm run build && npm prune --omit=dev --no-fund --no-audit

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3088
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3088
CMD ["node", "dist/node/server/main.js"]

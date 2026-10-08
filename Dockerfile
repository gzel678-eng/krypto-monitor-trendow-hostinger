FROM node:22-bookworm-slim AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production PORT=3005 KRYPTOTRENDS_DB_PATH=/data/db.sqlite
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /data && chown node:node /data
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 3005
CMD ["npm", "run", "start"]

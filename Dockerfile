# Satu image untuk API dan Worker (ROLE=all|api|worker). Belum diuji dengan docker di sandbox; diuji lewat build lokal (npm run build).
FROM node:22-slim AS build
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npx tsc -p tsconfig.json
RUN cp src/db/schema.sql dist/src/db/schema.sql

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
EXPOSE 8080
CMD ["node", "dist/src/start.js"]

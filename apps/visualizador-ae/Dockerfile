# Backend de Visualizador Algoritmos y Estructuras detrás del gateway de asado.
# Solo escucha en la red interna; se llega a través de la API de asado.
FROM ghcr.io/amacneil/dbmate:2.37.0@sha256:0101fcc9999596f4a6930e5627296cd91f3bfa225e3e8c1699fc00881e439cc6 AS dbmate

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=dbmate /usr/local/bin/dbmate /usr/local/bin/dbmate
COPY gateway.js healthcheck.js server.js workspaces.js version.json ./
COPY db/ ./db/
COPY docker/entrypoint.sh /usr/local/bin/visualizador-ae-entrypoint

USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=6 CMD ["node", "/app/healthcheck.js"]
ENTRYPOINT ["/usr/local/bin/visualizador-ae-entrypoint"]

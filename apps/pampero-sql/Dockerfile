# Backend de Pampero SQL: la app de Jorge Insfran (api/, upstream websql) detrás
# del servidor de asado (asado/), que verifica la firma del gateway. Solo
# escucha en la red interna; se llega a través de la API de asado.
FROM ghcr.io/amacneil/dbmate:2.37.0@sha256:0101fcc9999596f4a6930e5627296cd91f3bfa225e3e8c1699fc00881e439cc6 AS dbmate

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000

# Dependencias del upstream (las usa también asado/): en /app/node_modules.
COPY api/package.json api/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=dbmate /usr/local/bin/dbmate /usr/local/bin/dbmate
COPY api/ ./api/
COPY asado/ ./asado/
COPY db/ ./db/
COPY docker/entrypoint.sh /usr/local/bin/pampero-sql-entrypoint

USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=6 CMD ["node", "/app/asado/healthcheck.js"]
ENTRYPOINT ["/usr/local/bin/pampero-sql-entrypoint"]

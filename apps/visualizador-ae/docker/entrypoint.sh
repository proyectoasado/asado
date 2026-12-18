#!/bin/sh
# Aplica las migraciones de la base propia y arranca el servidor.
set -eu
if [ -n "${VISUALIZADOR_AE_APP_DATABASE_URL:-}" ]; then
    dbmate --url "$VISUALIZADOR_AE_APP_DATABASE_URL" --migrations-dir /app/db/migrations \
           --migrations-table visualizador_ae_migrations --no-dump-schema --wait up
fi
exec node /app/server.js

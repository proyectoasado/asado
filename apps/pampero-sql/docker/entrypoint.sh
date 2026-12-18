#!/bin/sh
# Aplica las migraciones de la base propia (historial) y arranca el servidor.
set -eu
if [ -n "${PAMPERO_SQL_APP_DATABASE_URL:-}" ]; then
    dbmate --url "$PAMPERO_SQL_APP_DATABASE_URL" --migrations-dir /app/db/migrations \
           --migrations-table pampero_sql_migrations --no-dump-schema --wait up
fi
exec node /app/asado/server.js

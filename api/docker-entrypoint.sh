#!/bin/sh
# =====================================================================
#  Arranque del contenedor de la API.
#
#  1. Espera a PostgreSQL y aplica las migraciones pendientes (dbmate).
#     Si una migración falla, el contenedor termina con error y la API no
#     arranca con un esquema a medias (dbmate corre cada migración en una
#     transacción, así que la base queda como estaba antes de esa migración).
#  2. Arranca la API (o el comando que se pase, p. ej. "python3 manage.py").
#
#  MIGRATE_ON_START=false desactiva el paso 1 (para migrar a mano con
#  ./gestionar.sh migrar).
# =====================================================================
set -eu

if [ "${MIGRATE_ON_START:-true}" != "false" ]; then
    echo "[migraciones] Aplicando migraciones pendientes..."
    # --no-dump-schema: en producción no se regenera db/schema.sql.
    /app/db/dbmate.sh --wait --no-dump-schema up
fi

exec "$@"

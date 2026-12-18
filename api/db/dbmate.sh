#!/bin/sh
# =====================================================================
#  Ejecuta dbmate con la configuración del proyecto.
#
#  Es el único punto de entrada a las migraciones: lo usan el contenedor de
#  la API al arrancar, ./gestionar.sh, "make migrate" y la suite de pruebas.
#
#    api/db/dbmate.sh up        aplica las migraciones pendientes
#    api/db/dbmate.sh status    muestra aplicadas y pendientes
#    api/db/dbmate.sh new xxx   crea db/migrations/<fecha>_xxx.sql
#    api/db/dbmate.sh dump      regenera db/schema.sql
#
#  La base se toma de DATABASE_URL (la misma que usa la API). Si dbmate está
#  instalado (dentro de la imagen de la API lo está) se usa directamente; si
#  no, se ejecuta la imagen oficial con Docker.
# =====================================================================
set -eu

# Versión fijada por digest. Si se cambia, actualizar también api/Dockerfile.
DBMATE_IMAGE="ghcr.io/amacneil/dbmate:2.37.0@sha256:0101fcc9999596f4a6930e5627296cd91f3bfa225e3e8c1699fc00881e439cc6"

DB_DIR="$(cd "$(dirname "$0")" && pwd)"
URL="${DATABASE_URL:?Definí DATABASE_URL (postgresql://usuario:clave@host:5432/base)}"

# dbmate (driver lib/pq) exige SSL salvo que la URL diga lo contrario; la
# API (psycopg2) negocia solo. Si la URL no fija sslmode se usa "disable",
# que es lo que corresponde para el PostgreSQL interno de Docker. Para una
# base administrada con SSL, poner ?sslmode=require en DATABASE_URL.
case "$URL" in
    *sslmode=*) ;;
    *\?*) URL="$URL&sslmode=disable" ;;
    *) URL="$URL?sslmode=disable" ;;
esac

# --migration-lock: si dos procesos migran a la vez, el segundo espera.
# La tabla de control es dbmate_migrations (schema_migrations la usaban las
# versiones anteriores del IDE y la elimina la migración inicial).
set -- --url "$URL" \
    --migrations-dir "$DB_DIR/migrations" \
    --schema-file "$DB_DIR/schema.sql" \
    --migrations-table dbmate_migrations \
    --migration-lock \
    "$@"

if command -v dbmate >/dev/null 2>&1; then
    exec dbmate "$@"
fi

if ! command -v docker >/dev/null 2>&1; then
    echo "dbmate no está instalado y Docker no está disponible." >&2
    echo "Instalalo (https://github.com/amacneil/dbmate) o instalá Docker." >&2
    exit 1
fi

# Misma ruta adentro y afuera del contenedor, red del host para llegar a la
# base por 127.0.0.1 y el UID del usuario para que schema.sql y las
# migraciones nuevas no queden a nombre de root.
exec docker run --rm --network host \
    --user "$(id -u):$(id -g)" \
    -v "$DB_DIR":"$DB_DIR" \
    -w "$DB_DIR" \
    "$DBMATE_IMAGE" "$@"

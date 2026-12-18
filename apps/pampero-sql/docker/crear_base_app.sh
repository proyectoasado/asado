#!/bin/sh
# Crea (o actualiza) la base propia de Pampero SQL, pampero_sql_app, en el
# PostgreSQL de asado (D15), con un rol propio que no puede conectarse a la
# base de la plataforma. Es idempotente: corre en cada `docker compose up`
# (servicio pampero-sql-init) y no toca datos existentes.
set -eu
: "${PAMPERO_SQL_APP_DB_PASSWORD:?Falta PAMPERO_SQL_APP_DB_PASSWORD en el .env}"

export PGPASSWORD="$POSTGRES_PASSWORD"
until pg_isready -q -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB"; do sleep 1; done

psql -v ON_ERROR_STOP=1 -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
     -v app_pw="$PAMPERO_SQL_APP_DB_PASSWORD" -v asado_db="$POSTGRES_DB" <<'SQL'
-- Los scripts de inicio de todas las apps corren a la vez y modifican los
-- permisos de la misma base (REVOKE CONNECT): dos a la vez fallan con
-- "tuple concurrently updated". Este candado, con la misma clave en todos,
-- los hace esperar su turno; se libera solo al terminar la sesión de psql.
SELECT pg_advisory_lock(hashtext('asado:crear_base_app')) \gset

SELECT 'CREATE ROLE pampero_sql_app LOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pampero_sql_app') \gexec
ALTER ROLE pampero_sql_app WITH LOGIN PASSWORD :'app_pw'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 10;

SELECT 'CREATE DATABASE pampero_sql_app OWNER pampero_sql_app'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'pampero_sql_app') \gexec

-- Cada rol entra solo a su base: la de asado deja de admitir a PUBLIC.
REVOKE CONNECT ON DATABASE :"asado_db" FROM PUBLIC;
REVOKE CONNECT ON DATABASE pampero_sql_app FROM PUBLIC;
GRANT CONNECT ON DATABASE pampero_sql_app TO pampero_sql_app;
SQL
echo "Base pampero_sql_app lista."

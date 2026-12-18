#!/bin/sh
# Crea (o actualiza) la base propia de Visualizador Algoritmos y Estructuras,
# visualizador_ae_app, en el PostgreSQL de asado, con un rol propio que no puede
# conectarse a la base de la plataforma. Es idempotente: corre en cada
# `docker compose up` (servicio visualizador-ae-init) y no toca datos existentes.
set -eu
: "${VISUALIZADOR_AE_APP_DB_PASSWORD:?Falta VISUALIZADOR_AE_APP_DB_PASSWORD en el .env}"

export PGPASSWORD="$POSTGRES_PASSWORD"
until pg_isready -q -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB"; do sleep 1; done

psql -v ON_ERROR_STOP=1 -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
     -v app_pw="$VISUALIZADOR_AE_APP_DB_PASSWORD" -v asado_db="$POSTGRES_DB" <<'SQL'
-- Los scripts de inicio de todas las apps corren a la vez y modifican los
-- permisos de la misma base (REVOKE CONNECT): dos a la vez fallan con
-- "tuple concurrently updated". Este candado, con la misma clave en todos,
-- los hace esperar su turno; se libera solo al terminar la sesión de psql.
SELECT pg_advisory_lock(hashtext('asado:crear_base_app')) \gset

SELECT 'CREATE ROLE visualizador_ae_app LOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'visualizador_ae_app') \gexec
ALTER ROLE visualizador_ae_app WITH LOGIN PASSWORD :'app_pw'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 10;

SELECT 'CREATE DATABASE visualizador_ae_app OWNER visualizador_ae_app'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'visualizador_ae_app') \gexec

REVOKE CONNECT ON DATABASE :"asado_db" FROM PUBLIC;
REVOKE CONNECT ON DATABASE visualizador_ae_app FROM PUBLIC;
GRANT CONNECT ON DATABASE visualizador_ae_app TO visualizador_ae_app;
SQL
echo "Base visualizador_ae_app lista."

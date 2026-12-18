#!/bin/bash
# Rol de solo lectura con el que Pampero SQL ejecuta las consultas de los
# estudiantes (D7, D8): solo SELECT sobre pampero, transacciones de solo
# lectura por defecto, tiempo máximo por sentencia y tope de conexiones.
set -euo pipefail
: "${PAMPERO_SQL_LECTOR_PASSWORD:?Falta PAMPERO_SQL_LECTOR_PASSWORD}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
     -v lector_pw="$PAMPERO_SQL_LECTOR_PASSWORD" <<'SQL'
CREATE ROLE pampero_lector LOGIN PASSWORD :'lector_pw'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 30;
ALTER ROLE pampero_lector SET default_transaction_read_only = on;
ALTER ROLE pampero_lector SET statement_timeout = '15s';
ALTER ROLE pampero_lector SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE pampero_lector SET work_mem = '8MB';
ALTER ROLE pampero_lector SET temp_file_limit = '64MB';

-- Solo puede conectarse a pampero.
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT ON DATABASE template1 FROM PUBLIC;
REVOKE CONNECT, TEMPORARY ON DATABASE pampero FROM PUBLIC;
GRANT CONNECT ON DATABASE pampero TO pampero_lector;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname pampero <<'SQL'
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO pampero_lector;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO pampero_lector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL PROCEDURES IN SCHEMA public FROM PUBLIC;
SQL

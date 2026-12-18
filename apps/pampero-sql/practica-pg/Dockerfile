# PostgreSQL de práctica de Pampero SQL (D7): la base pampero de Jorge
# Insfran, con el locale es_ES.utf8 que usa su script (como el Dockerfile de
# PostgreSQL/Docker del upstream), y un rol de solo lectura para la app. Los
# estudiantes ejecutan SQL acá: no comparte servidor con los datos de asado.
#
# Los datos viven en un tmpfs (docker-compose.yml): cada arranque carga la base
# de cero y verifica su integridad con el script de prueba del autor.
FROM postgres:16-bookworm

RUN localedef -i es_ES -c -f UTF-8 -A /usr/share/locale/locale.alias es_ES.UTF-8
ENV LANG=es_ES.utf8

COPY pampero/PostgreSQL/pamperopostgre.sql /docker-entrypoint-initdb.d/10_pampero.sql
COPY practica-pg/20_lector.sh /docker-entrypoint-initdb.d/20_lector.sh
COPY practica-pg/30_verificar.sh /docker-entrypoint-initdb.d/30_verificar.sh
COPY pampero/PostgreSQL/pamperopostgre.test.sql /opt/pampero/pamperopostgre.test.sql
COPY practica-pg/listo.sh /usr/local/bin/pampero-listo

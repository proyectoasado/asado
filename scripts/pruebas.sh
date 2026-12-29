#!/usr/bin/env bash
# =====================================================================
#  Ejecuta la suite de pruebas de la API contra un PostgreSQL y un Redis
#  temporales (contenedores Docker que se eliminan al terminar).
#  Requiere en el host: gcc-14, python3-tornado, python3-psycopg2 y
#  python3-websockets.
#
#  Además prueba Pampero SQL (apps/pampero-sql): las pruebas de Node del
#  upstream y del servidor de asado, y el backend real (con su PostgreSQL de
#  práctica) detrás del gateway. SIN_PAMPERO_SQL=1 omite esta parte.
#
#  Uso: ./scripts/pruebas.sh            (o "make test" desde la raíz)
# =====================================================================
# Ante cualquier fallo se corta la ejecución: no tiene sentido seguir si no se
# pudieron crear los contenedores de prueba.
set -euo pipefail

# Raíz del repositorio, para invocar el Makefile de la API sin depender del
# directorio desde el que se lance el script.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Los contenedores llevan el PID en el nombre: dos ejecuciones simultáneas no
# chocan entre sí.
SUFIJO="$$"
PG="c23ide_test_pg_$SUFIJO"
REDIS="c23ide_test_redis_$SUFIJO"
RED="c23ide_test_red_$SUFIJO"
SQLLAB="c23ide_test_sqllab_$SUFIJO"
PAMPERO_API="c23ide_test_pampero_$SUFIJO"
PAMPERO_DIR="$ROOT_DIR/apps/pampero-sql"
VIS_API="c23ide_test_vis_$SUFIJO"
VIS_DIR="$ROOT_DIR/apps/visualizador-ae"
# Mismo secreto que fija la suite para el gateway (api/tests/test_runner.py).
SECRETO_GATEWAY="secreto-de-pruebas-del-gateway"

# Limpieza garantizada al salir (éxito, fallo o Ctrl+C): elimina los
# contenedores temporales para no dejar PostgreSQL/Redis consumiendo recursos.
limpiar() {
    docker rm -f "$PG" "$REDIS" "$SQLLAB" "$PAMPERO_API" "$VIS_API" >/dev/null 2>&1 || true
    docker network rm "$RED" >/dev/null 2>&1 || true
}
trap limpiar EXIT

# Servicios efímeros:
# - PostgreSQL 16 con contraseña y base descartables.
# - Redis 7 sin persistencia.
# - "-p 127.0.0.1::puerto" publica solo en loopback y deja que Docker elija
#   un puerto libre, que luego se lee con "docker port".
# La versión del sistema (VERSION), la de la API y la del frontend deben
# coincidir: se actualizan juntas en cada versión.
VERSION_SISTEMA="$(tr -d '[:space:]' < "$ROOT_DIR/VERSION")"
VERSION_API="$(sed -n 's/^__version__ = "\(.*\)"$/\1/p' "$ROOT_DIR/api/backend/version.py")"
VERSION_FRONT="$(sed -n 's/^ *"version": "\(.*\)",$/\1/p' "$ROOT_DIR/frontend/package.json" | head -n1)"
if [ "$VERSION_SISTEMA" != "$VERSION_API" ] || [ "$VERSION_SISTEMA" != "$VERSION_FRONT" ]; then
    echo "[pruebas] ✖ Versiones distintas: VERSION=$VERSION_SISTEMA, API=$VERSION_API, frontend=$VERSION_FRONT" >&2
    exit 1
fi
echo "[pruebas] Versión $VERSION_SISTEMA (sistema, API y frontend)."

# ide-c23-offline/ (trabajo sin conexión) lleva una copia de las utilidades
# del IDE: tiene que ser idéntica. Además se compila y ejecuta un programa de
# prueba con su Makefile (en una copia temporal, para no dejar archivos).
for archivo in utilidades.h utilidades.c LICENSE; do
    if ! cmp -s "$ROOT_DIR/api/lib/$archivo" "$ROOT_DIR/ide-c23-offline/lib/$archivo"; then
        echo "[pruebas] ✖ ide-c23-offline/lib/$archivo difiere de api/lib/$archivo: copiá la versión de api/lib." >&2
        exit 1
    fi
done
OFFLINE_TMP="$(mktemp -d)"
cp -r "$ROOT_DIR/ide-c23-offline/." "$OFFLINE_TMP/"
mkdir -p "$OFFLINE_TMP/tp"
printf '#ifndef MODULO_H\n#define MODULO_H\nint doble(int x);\n#endif\n' > "$OFFLINE_TMP/tp/modulo.h"
printf '#include "modulo.h"\nint doble(int x) { return 2 * x; }\n' > "$OFFLINE_TMP/tp/modulo.c"
printf '#include <stdio.h>\n#include "utilidades.h"\n#include "modulo.h"\nint main(void) {\n    string s = leer_string("Nombre: ");\n    bool ok = doble(leer_int("N: ")) == 14;\n    printf("%%s %%s\\n", s, ok ? "ok" : "mal");\n    free(s);\n    return 0;\n}\n' > "$OFFLINE_TMP/tp/main.c"
if ! SALIDA_OFFLINE="$(printf 'Ana\nx\n7\n' | make -s -C "$OFFLINE_TMP" ejecutar ARCHIVO=tp/main.c 2>&1)" \
        || ! grep -q "Ana ok" <<< "$SALIDA_OFFLINE"; then
    echo "[pruebas] ✖ El Makefile de ide-c23-offline no compiló o no ejecutó bien:" >&2
    echo "$SALIDA_OFFLINE" >&2
    rm -rf "$OFFLINE_TMP"
    exit 1
fi
rm -rf "$OFFLINE_TMP"
echo "[pruebas] ide-c23-offline: utilidades iguales a las del IDE y Makefile funcionando."

echo "[pruebas] Páginas para buscadores e indexación (ALLOW_INDEXING)..."
node --test "$ROOT_DIR"/frontend/build/*.test.js | sed 's/^/[pruebas]   /'

echo "[pruebas] Iniciando PostgreSQL y Redis temporales..."
docker run -d --rm --name "$PG" -e POSTGRES_PASSWORD=pruebas -e POSTGRES_DB=pruebas \
    -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
docker run -d --rm --name "$REDIS" -p 127.0.0.1::6379 valkey/valkey:8.1-alpine >/dev/null

# Puertos asignados dinámicamente por Docker. Se pasan a la suite mediante
# TEST_DATABASE_URL y TEST_REDIS_URL.
PG_PORT="$(docker port "$PG" 5432/tcp | head -n1 | awk -F: '{print $NF}')"
REDIS_PORT="$(docker port "$REDIS" 6379/tcp | head -n1 | awk -F: '{print $NF}')"

# Espera activa a que PostgreSQL acepte conexiones (máximo ~60 s).
for _ in $(seq 1 60); do
    docker exec "$PG" pg_isready -U postgres -d pruebas >/dev/null 2>&1 && break
    sleep 1
done
# pg_isready responde antes de que termine el script de inicialización: se
# agrega una pausa corta para no conectar mientras crea usuarios/tablas.
# pg_isready responde antes de que termine el script de inicialización.
sleep 2

# La API toma estas variables en modo prueba. La base se crea vacía: las
# migraciones/esquema los aplica la propia suite.
export TEST_DATABASE_URL="postgresql://postgres:pruebas@127.0.0.1:${PG_PORT}/pruebas"
# SIN_REDIS=1 ./scripts/pruebas.sh prueba las sesiones en memoria.
# SIN_REDIS=1 fuerza el backend de sesiones en memoria, útil para probar ese
# camino sin depender del contenedor de Redis.
if [ -n "${SIN_REDIS:-}" ]; then
    export TEST_REDIS_URL=""
else
    export TEST_REDIS_URL="redis://127.0.0.1:${REDIS_PORT}/0"
fi

echo "[pruebas] Sesiones: ${TEST_REDIS_URL:-memoria}"

# ---------------------------------------------------------------------
# Pampero SQL
# ---------------------------------------------------------------------
if [ -z "${SIN_PAMPERO_SQL:-}" ]; then
    echo "[pruebas] Pampero SQL: pruebas de Node (upstream y servidor de asado)..."
    # Las dependencias se instalan en el contenedor, fuera del repositorio.
    docker run --rm -v "$PAMPERO_DIR":/src:ro node:22-alpine sh -c '
        set -e
        mkdir /app && cp -r /src/api /src/asado /app/
        cd /app && cp api/package.json api/package-lock.json . && npm ci --no-audit --no-fund >/dev/null
        cd /app/api && node --test 2>&1 | tail -n 8
        cd /app && node --test asado/test/*.test.js 2>&1 | tail -n 8' \
        | sed 's/^/[pruebas]   /'

    echo "[pruebas] Pampero SQL: PostgreSQL de práctica y backend real..."
    docker build -q -t asado-sqllab-pg-pruebas -f "$PAMPERO_DIR/practica-pg/Dockerfile" "$PAMPERO_DIR" >/dev/null
    docker build -q -t asado-pampero-sql-api-pruebas "$PAMPERO_DIR" >/dev/null
    docker network create "$RED" >/dev/null
    docker network connect --alias db "$RED" "$PG"
    docker run -d --rm --name "$SQLLAB" --network "$RED" --network-alias sqllab-pg \
        -e POSTGRES_PASSWORD=pruebas -e PAMPERO_SQL_LECTOR_PASSWORD=lector-pruebas \
        --tmpfs /var/lib/postgresql/data asado-sqllab-pg-pruebas >/dev/null
    # Base propia de la app en el PostgreSQL de pruebas (como pampero-sql-init).
    docker run --rm --network "$RED" -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=pruebas \
        -e POSTGRES_DB=pruebas -e PAMPERO_SQL_APP_DB_PASSWORD=app-pruebas \
        -v "$PAMPERO_DIR/docker/crear_base_app.sh":/init.sh:ro postgres:16-alpine sh /init.sh \
        | sed 's/^/[pruebas]   /'
    for _ in $(seq 1 90); do
        docker exec "$SQLLAB" pampero-listo >/dev/null 2>&1 && break
        sleep 1
    done
    docker exec "$SQLLAB" pampero-listo || { echo "[pruebas] ✖ La base de práctica no arrancó." >&2; docker logs "$SQLLAB" >&2; exit 1; }
    # Tiempo máximo corto para probar el corte de consultas lentas.
    docker run -d --rm --name "$PAMPERO_API" --network "$RED" -p 127.0.0.1::3000 \
        -e APP_GATEWAY_SECRET="$SECRETO_GATEWAY" -e POSTGRES_HOST=sqllab-pg -e POSTGRES_DATABASE=pampero \
        -e POSTGRES_USER=pampero_lector -e POSTGRES_PASSWORD=lector-pruebas -e POSTGRES_SSL=false \
        -e READ_ONLY_MODE=true -e QUERY_TIMEOUT_MS=1000 -e MAX_RESULT_ROWS=50 \
        -e PAMPERO_SQL_APP_DATABASE_URL="postgresql://pampero_sql_app:app-pruebas@db:5432/pampero_sql_app?sslmode=disable" \
        asado-pampero-sql-api-pruebas >/dev/null
    for _ in $(seq 1 60); do
        [ "$(docker inspect -f '{{.State.Health.Status}}' "$PAMPERO_API" 2>/dev/null)" = healthy ] && break
        sleep 1
    done
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$PAMPERO_API")" = healthy ] \
        || { echo "[pruebas] ✖ El backend de Pampero SQL no arrancó." >&2; docker logs "$PAMPERO_API" >&2; exit 1; }
    PAMPERO_PORT="$(docker port "$PAMPERO_API" 3000/tcp | head -n1 | awk -F: '{print $NF}')"
    export TEST_PAMPERO_SQL_URL="http://127.0.0.1:${PAMPERO_PORT}"
    echo "[pruebas] Pampero SQL listo en $TEST_PAMPERO_SQL_URL"
fi

# ---------------------------------------------------------------------
# Visualizador Algoritmos y Estructuras
# ---------------------------------------------------------------------
if [ -z "${SIN_VISUALIZADOR_AE:-}" ]; then
    echo "[pruebas] Visualizador AE: pruebas de Node (motor de listas, dibujo, historial y servidor)..."
    node --test "$ROOT_DIR"/frontend/src/apps/visualizador-ae/utils/*.test.js \
        | sed 's/^/[pruebas]   /'
    docker run --rm -v "$VIS_DIR":/src:ro node:22-alpine sh -c '
        set -e
        mkdir /app && cp -r /src/package.json /src/package-lock.json /src/gateway.js /src/server.js /src/workspaces.js /src/version.json /src/test /app/
        cd /app && npm ci --no-audit --no-fund >/dev/null
        node --test test/*.test.js' \
        | sed 's/^/[pruebas]   /'

    echo "[pruebas] Visualizador AE: base propia y backend real..."
    docker build -q -t asado-visualizador-ae-api-pruebas "$VIS_DIR" >/dev/null
    if ! docker network inspect "$RED" >/dev/null 2>&1; then
        docker network create "$RED" >/dev/null
        docker network connect --alias db "$RED" "$PG"
    fi
    docker run --rm --network "$RED" -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=pruebas \
        -e POSTGRES_DB=pruebas -e VISUALIZADOR_AE_APP_DB_PASSWORD=vis-app-pruebas \
        -v "$VIS_DIR/docker/crear_base_app.sh":/init.sh:ro postgres:16-alpine sh /init.sh \
        | sed 's/^/[pruebas]   /'
    docker run -d --rm --name "$VIS_API" --network "$RED" -p 127.0.0.1::3000 \
        -e APP_GATEWAY_SECRET="$SECRETO_GATEWAY" \
        -e VISUALIZADOR_AE_APP_DATABASE_URL="postgresql://visualizador_ae_app:vis-app-pruebas@db:5432/visualizador_ae_app?sslmode=disable" \
        asado-visualizador-ae-api-pruebas >/dev/null
    for _ in $(seq 1 60); do
        [ "$(docker inspect -f '{{.State.Health.Status}}' "$VIS_API" 2>/dev/null)" = healthy ] && break
        sleep 1
    done
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$VIS_API")" = healthy ] \
        || { echo "[pruebas] ✖ El backend de Visualizador AE no arrancó." >&2; docker logs "$VIS_API" >&2; exit 1; }
    VIS_PORT="$(docker port "$VIS_API" 3000/tcp | head -n1 | awk -F: '{print $NF}')"
    export TEST_VISUALIZADOR_AE_URL="http://127.0.0.1:${VIS_PORT}"
    echo "[pruebas] Visualizador AE listo en $TEST_VISUALIZADOR_AE_URL"
fi
# Ejecuta la suite desde el Makefile de la API (mismo comando que "make test"
# en la raíz), heredando las variables TEST_* exportadas arriba.
make -C "$ROOT_DIR/api" test

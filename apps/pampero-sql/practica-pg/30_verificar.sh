#!/bin/bash
# Verifica la carga con el script de prueba del autor (cantidad de registros
# y checksum de cada tabla). Si algo no coincide, el contenedor no arranca.
set -euo pipefail

resumen="$(psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -At -F '|' \
    -f /opt/pampero/pamperopostgre.test.sql | grep -E '^(CRC|Cantidad)\|')"
echo "Verificación de pampero:"
echo "$resumen"
if [ "$(grep -c '|OK$' <<<"$resumen")" -ne 2 ]; then
    echo "La base pampero no se cargó completa (ver la verificación de arriba)." >&2
    exit 1
fi
touch /var/lib/postgresql/data/pampero_lista

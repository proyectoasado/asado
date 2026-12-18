#!/bin/sh
# Genera /tmp/asado-real-ip.conf, que incluye default.conf, a partir de
# TRUSTED_PROXIES (CIDR separados por coma). Corre como parte del entrypoint
# de la imagen de Nginx, antes de iniciarlo. El sistema de archivos del
# contenedor es de solo lectura: /tmp es un tmpfs.
#
# Con proxies de confianza, Nginx reemplaza $remote_addr por la IP del
# usuario tomada de X-Forwarded-For, pero solo si la conexión viene de uno de
# esos proxies; recorre la cabecera de derecha a izquierda y se queda con la
# primera dirección que no es de confianza (no se puede falsificar agregando
# direcciones a la cabecera).
set -eu

SALIDA=/tmp/asado-real-ip.conf
: > "$SALIDA"

PROXIES="${TRUSTED_PROXIES:-}"
[ -n "$PROXIES" ] || exit 0

# Solo dígitos, letras hexadecimales, ".", ":", "/" y ",": evita inyectar
# directivas en la configuración de Nginx.
case "$PROXIES" in
    *[!0-9A-Fa-f.:/,\ ]*)
        echo "15-asado-real-ip.sh: TRUSTED_PROXIES inválida: $PROXIES" >&2
        exit 1
        ;;
esac

for cidr in $(echo "$PROXIES" | tr ',' ' '); do
    echo "set_real_ip_from $cidr;" >> "$SALIDA"
done
{
    echo "real_ip_header X-Forwarded-For;"
    echo "real_ip_recursive on;"
} >> "$SALIDA"
echo "15-asado-real-ip.sh: IP real desde X-Forwarded-For de: $PROXIES"

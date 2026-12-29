#!/bin/sh
# Decide, al arrancar, si buscadores e IA pueden indexar la instalación.
# Completa las plantillas de las páginas públicas (build/paginas.js) y genera
# robots.txt y la configuración de la cabecera X-Robots-Tag.
#
# - ALLOW_INDEXING=true: se indexan solo las páginas públicas (inicio, apps y
#   novedades); el resto de las direcciones sigue con noindex.
# - Cualquier otro valor (por defecto): no se indexa nada.
# - PUBLIC_BASE_URL: dirección pública (https://...). Sin ella no se publican
#   sitemap.xml, la dirección canónica ni la imagen para compartir enlaces.
#
# El sistema de archivos del contenedor es de solo lectura: /tmp es un tmpfs.
set -eu

PLANTILLAS="${ASADO_PLANTILLAS:-/usr/share/asado/paginas}"
SALIDA="${ASADO_PAGINAS:-/tmp/asado-paginas}"
CONF="${ASADO_INDEXACION_CONF:-/tmp/asado-indexacion.conf}"

URL="${PUBLIC_BASE_URL:-}"
while [ "${URL%/}" != "$URL" ]; do URL="${URL%/}"; done
# Solo caracteres de una dirección: el valor se usa en sed y queda en el HTML.
case "$URL" in
    '') ;;
    *[!A-Za-z0-9.:/_-]*) echo "16-asado-indexacion.sh: PUBLIC_BASE_URL inválida, se ignora" >&2; URL='' ;;
    http://?*|https://?*) ;;
    *) echo "16-asado-indexacion.sh: PUBLIC_BASE_URL tiene que empezar con http:// o https://, se ignora" >&2; URL='' ;;
esac

case "$(echo "${ALLOW_INDEXING:-false}" | tr 'A-Z' 'a-z')" in
    true|1|yes|on|si|sí) INDEXAR=1; ROBOTS='index, follow, max-image-preview:large' ;;
    *) INDEXAR=0; ROBOTS='noindex, nofollow' ;;
esac

rm -rf "$SALIDA"
mkdir -p "$SALIDA"

for plantilla in "$PLANTILLAS"/*.html; do
    if [ -n "$URL" ]; then
        sed -e "s|@@ROBOTS@@|$ROBOTS|g" -e "s|@@URL@@|$URL|g" "$plantilla"
    else
        sed -e "s|@@ROBOTS@@|$ROBOTS|g" -e '/@@URL@@/d' "$plantilla"
    fi > "$SALIDA/$(basename "$plantilla")"
done

if [ "$INDEXAR" = 1 ]; then
    # La regla general incluye a los rastreadores de las IA.
    printf 'User-agent: *\nAllow: /\n' > "$SALIDA/robots.txt"
    sed -e "s|@@URL@@|$URL|g" "$PLANTILLAS/llms.txt" > "$SALIDA/llms.txt"
    if [ -n "$URL" ]; then
        printf '\nSitemap: %s/sitemap.xml\n' "$URL" >> "$SALIDA/robots.txt"
        sed -e "s|@@URL@@|$URL|g" "$PLANTILLAS/sitemap.xml" > "$SALIDA/sitemap.xml"
    fi
    # Se mira la dirección pedida ($request_uri), no el archivo que la resuelve.
    cat > "$CONF" <<'EOF'
map $request_uri $asado_robots {
    default "noindex, nofollow";
    "~^/(ide-c23|pampero-sql|visualizador-ae|novedades)?(\?.*)?$" "";
    "~^/(assets/.+\.|compartir\.png|favicon|icon-|apple-touch-icon|robots\.txt|sitemap\.xml|llms\.txt)" "";
}
EOF
    echo "16-asado-indexacion.sh: indexación activada (${URL:-sin PUBLIC_BASE_URL: no hay sitemap})"
else
    # Un buscador que no puede leer la página no ve su "noindex" y puede listar
    # igual la dirección si alguien la enlaza: a los que lo respetan se les
    # deja leer; al resto (incluidas las IA) se les pide que no entren.
    cat > "$SALIDA/robots.txt" <<'EOF'
User-agent: Googlebot
User-agent: Bingbot
User-agent: DuckDuckBot
Allow: /

User-agent: *
Disallow: /
EOF
    printf 'map $request_uri $asado_robots {\n    default "noindex, nofollow";\n}\n' > "$CONF"
    echo "16-asado-indexacion.sh: indexación desactivada (ALLOW_INDEXING)"
fi

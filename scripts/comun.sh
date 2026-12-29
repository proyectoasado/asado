#!/usr/bin/env bash
# Funciones compartidas por start_docker.sh y gestionar.sh.
# Se carga con "source"; no se ejecuta directamente.

# Raíz del repositorio calculada desde la ubicación de este archivo, no desde
# el directorio actual: así funciona aunque se invoque desde otra carpeta.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Datos persistentes (PostgreSQL, Redis y respaldos). Es lo único que hay que
# conservar para migrar la instalación.
DATA_DIR="$ROOT_DIR/datos_docker"
# Archivo de configuración y secretos. Nunca se versiona.
ENV_FILE="$ROOT_DIR/.env"

# Todo comando posterior (docker compose, rutas relativas) corre desde la raíz.
cd "$ROOT_DIR"

# Helpers de salida: info va a stdout; aviso y error, a stderr. error además
# termina el script para que los flujos destructivos no sigan tras un fallo.
info()  { echo "[asado] $*"; }
aviso() { echo "[asado] ⚠ $*" >&2; }
error() { echo "[asado] ✖ $*" >&2; exit 1; }

# Detección de Compose: prioriza el plugin integrado en Docker y cae al binario
# histórico docker-compose. Falla temprano si no hay ninguno.
detectar_compose() {
    command -v docker &>/dev/null || error "docker no está instalado o no está en el PATH."
    if docker compose version &>/dev/null; then
        COMPOSE=(docker compose)
    elif command -v docker-compose &>/dev/null; then
        COMPOSE=(docker-compose)
    else
        error "No se encontró docker compose ni docker-compose."
    fi
}

# Envoltorio fino para no repetir la selección de comando en cada llamada.
compose() {
    "${COMPOSE[@]}" "$@"
}

# Genera un secreto hexadecimal (solo 0-9a-f): es seguro para incluirlo en
# URLs de conexión y para reemplazarlo con sed sin escapar caracteres.
secreto() {
    # Hex: seguro para URLs y para sed.
    if command -v openssl &>/dev/null; then
        openssl rand -hex "${1:-24}"
    else
        python3 -c "import secrets; print(secrets.token_hex(${1:-24}))"
    fi
}

# Lee una variable del .env sin hacer "source": el archivo podría contener
# valores con espacios, # o comillas que romperían la shell. Toma la última
# aparición y quita comillas simples o dobles envolventes.
valor_env() {
    # Lee una variable del .env (sin evaluar el archivo).
    [ -f "$ENV_FILE" ] || return 0
    grep -E "^[[:space:]]*$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

# Primer arranque: crea .env a partir de .env.example reemplazando solo los
# secretos por valores aleatorios. Los secretos generados son:
# - POSTGRES_PASSWORD y REDIS_PASSWORD (24 bytes -> 48 hex)
# - COOKIE_SECRET (32 bytes -> 64 hex) para firmar cookies de sesión.
# - APP_GATEWAY_SECRET (32 bytes -> 64 hex) para firmar la identidad que el
#   gateway manda a los backends de las apps.
# - SQLLAB_PG_PASSWORD, PAMPERO_SQL_LECTOR_PASSWORD y PAMPERO_SQL_APP_DB_PASSWORD
#   (24 bytes -> 48 hex) para las bases de Pampero SQL.
crear_env_si_falta() {
    [ -f "$ENV_FILE" ] && return 0
    [ -f "$ROOT_DIR/.env.example" ] || error "No se encontró .env ni .env.example."

    # Salvaguarda: si ya existen datos de PostgreSQL pero falta .env, la
    # contraseña original se perdió y la base no podría abrirse. Es mejor
    # abortar que generar una nueva y dejar los datos inaccesibles.
    if [ -d "$DATA_DIR/postgres" ] && [ -n "$(ls -A "$DATA_DIR/postgres" 2>/dev/null)" ]; then
        error "Existe $DATA_DIR/postgres con datos pero falta .env: la contraseña de la base ya fue fijada al crearla. Restaurá el .env original o reinstalá con './gestionar.sh reinstalar'."
    fi

    info "No existe .env: se crea a partir de .env.example con secretos aleatorios."
    # Se reemplazan únicamente las líneas de secretos; el resto de
    # .env.example se copia tal cual (puerto, Turnstile, límites, etc.).
    sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(secreto 24)/" \
        -e "s/^REDIS_PASSWORD=.*/REDIS_PASSWORD=$(secreto 24)/" \
        -e "s/^COOKIE_SECRET=.*/COOKIE_SECRET=$(secreto 32)/" \
        -e "s/^APP_GATEWAY_SECRET=.*/APP_GATEWAY_SECRET=$(secreto 32)/" \
        -e "s/^SQLLAB_PG_PASSWORD=.*/SQLLAB_PG_PASSWORD=$(secreto 24)/" \
        -e "s/^PAMPERO_SQL_LECTOR_PASSWORD=.*/PAMPERO_SQL_LECTOR_PASSWORD=$(secreto 24)/" \
        -e "s/^PAMPERO_SQL_APP_DB_PASSWORD=.*/PAMPERO_SQL_APP_DB_PASSWORD=$(secreto 24)/" \
        -e "s/^VISUALIZADOR_AE_APP_DB_PASSWORD=.*/VISUALIZADOR_AE_APP_DB_PASSWORD=$(secreto 24)/" \
        "$ROOT_DIR/.env.example" > "$ENV_FILE"
    # Solo el dueño puede leer el archivo: contiene las claves de la base,
    # Redis y la firma de cookies.
    chmod 600 "$ENV_FILE"
    local puerto
    # Si el 8080 está ocupado se busca el siguiente libre y se guarda en
    # APP_PORT para que docker-compose publique ese puerto.
    puerto="$(buscar_puerto_libre 8080)"
    sed -i "s/^APP_PORT=.*/APP_PORT=${puerto}/" "$ENV_FILE"
    info "Puerto publicado: ${puerto} (APP_PORT en .env)."
    preguntar_indexacion
    info "Revisá .env para configurar Turnstile, HTTPS (COOKIE_SECURE) y demás opciones."
}

# Solo en la primera instalación: pregunta si buscadores e IA pueden indexar
# la plataforma (ALLOW_INDEXING) y, en ese caso, su dirección pública. Sin
# terminal interactiva, o con Enter, queda el valor por defecto: no indexar.
preguntar_indexacion() {
    local respuesta url
    [ -t 0 ] || return 0
    echo ""
    echo "  ¿Permitir que los buscadores (Google, Bing) y las IA indexen las páginas"
    echo "  públicas de esta instalación? Se cambia después con ALLOW_INDEXING en .env."
    read -r -p "  Indexar [s/N]: " respuesta || respuesta=""
    case "$respuesta" in
        s|S|si|SI|Si|sí|Sí|SÍ) ;;
        *) info "Indexación desactivada."; return 0 ;;
    esac
    sed -i "s/^ALLOW_INDEXING=.*/ALLOW_INDEXING=true/" "$ENV_FILE"
    while true; do
        read -r -p "  Dirección pública (ej.: https://ide.ejemplo.edu.ar; Enter para definirla después): " url || url=""
        [ -n "$url" ] || break
        if [[ "$url" =~ ^https?://[A-Za-z0-9.:/_-]+$ ]]; then
            sed -i "s|^PUBLIC_BASE_URL=.*|PUBLIC_BASE_URL=${url%/}|" "$ENV_FILE"
            break
        fi
        aviso "Tiene que empezar con http:// o https:// y no llevar espacios."
    done
    info "Indexación activada${url:+ para ${url%/}}."
}

# Actualizaciones: agrega a .env las claves nuevas que aparezcan en
# .env.example sin tocar las existentes. Los secretos nuevos se generan al
# azar; el resto toma el valor de ejemplo. Así una versión nueva no rompe la
# configuración ya personalizada.
completar_env() {
    # Agrega al .env las variables nuevas de .env.example que falten (por
    # ejemplo al actualizar a una versión con más opciones). Los secretos se
    # generan aleatoriamente; el resto toma el valor de ejemplo.
    local linea clave valor agregadas=0
    [ -f "$ENV_FILE" ] && [ -f "$ROOT_DIR/.env.example" ] || return 0
    while IFS= read -r linea; do
        # Solo se consideran líneas con formato CLAVE=valor; comentarios y
        # líneas vacías se ignoran.
        [[ "$linea" =~ ^([A-Z_][A-Z0-9_]*)=(.*)$ ]] || continue
        clave="${BASH_REMATCH[1]}"
        valor="${BASH_REMATCH[2]}"
        # Si la clave ya existe, no se duplica.
        grep -qE "^[[:space:]]*${clave}=" "$ENV_FILE" && continue
        case "$clave" in
            POSTGRES_PASSWORD|REDIS_PASSWORD|SQLLAB_PG_PASSWORD|PAMPERO_SQL_LECTOR_PASSWORD|PAMPERO_SQL_APP_DB_PASSWORD|VISUALIZADOR_AE_APP_DB_PASSWORD)
                valor="$(secreto 24)" ;;
            COOKIE_SECRET|APP_GATEWAY_SECRET) valor="$(secreto 32)" ;;
        esac
        [ "$agregadas" = 0 ] && printf '\n# Variables agregadas automáticamente al actualizar (%s)\n' "$(date +%F)" >> "$ENV_FILE"
        printf '%s=%s\n' "$clave" "$valor" >> "$ENV_FILE"
        agregadas=$((agregadas + 1))
        info "Se agregó $clave al .env."
    done < "$ROOT_DIR/.env.example"
    actualizar_valores_por_defecto
}

actualizar_valores_por_defecto() {
    # Cuando cambia el valor por defecto de una variable, se actualiza solo
    # si el .env conserva exactamente el valor por defecto anterior (es
    # decir, nadie lo personalizó). Formato: CLAVE:anterior:nuevo.
    local regla clave anterior nuevo
    for regla in "DB_POOL_MAX:10:20" "MAX_CONCURRENT_RUNS:20:150"; do
        IFS=: read -r clave anterior nuevo <<< "$regla"
        if grep -qE "^${clave}=${anterior}[[:space:]]*$" "$ENV_FILE"; then
            sed -i -E "s/^${clave}=${anterior}[[:space:]]*$/${clave}=${nuevo}/" "$ENV_FILE"
            info "Se actualizó $clave de $anterior a $nuevo (nuevo valor por defecto)."
        fi
    done
}

# Crea los bind mounts que Docker necesita antes de levantar los servicios.
# datos_docker/ y backups/ quedan en 700: solo el usuario que administra el
# servidor puede leerlos.
preparar_directorios() {
    mkdir -p "$DATA_DIR/postgres" "$DATA_DIR/valkey" "$DATA_DIR/backups"
    chmod 700 "$DATA_DIR" "$DATA_DIR/backups" 2>/dev/null || true
}

# Espera a que el healthcheck de la API pase a "healthy". Consulta el estado
# real del contenedor (no solo que exista) durante 90 intentos de 2 s.
esperar_api() {
    local id estado
    info "Esperando a que la API esté lista..."
    for _ in $(seq 1 90); do
        id="$(compose ps -q api 2>/dev/null)"
        if [ -n "$id" ]; then
            estado="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null)"
            [ "$estado" = "healthy" ] && return 0
        fi
        sleep 2
    done
    compose logs --tail=40 api >&2
    error "La API no quedó saludable. Revisá los logs: ./gestionar.sh logs api"
}

# Levanta solo PostgreSQL y espera a que acepte conexiones (hasta 60 s).
iniciar_db() {
    compose up -d db >/dev/null
    for _ in $(seq 1 60); do
        compose exec -T db sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null 2>&1 && return 0
        sleep 1
    done
    error "PostgreSQL no respondió. Revisá los logs: ./gestionar.sh logs db"
}

# Respaldo comprimido de la base en datos_docker/backups/. Requiere el
# servicio db en marcha. El sufijo opcional identifica el motivo (p. ej.
# "pre_actualizacion"). --clean --if-exists permite restaurarlo sobre una
# base existente sin borrarla a mano.
respaldar_db() {
    local archivo
    preparar_directorios
    archivo="$DATA_DIR/backups/c23ide_$(date +%Y%m%d_%H%M%S)${1:+_$1}.sql.gz"
    compose exec -T db sh -c 'pg_dump --clean --if-exists -U "$POSTGRES_USER" "$POSTGRES_DB"' </dev/null | gzip > "$archivo"
    chmod 600 "$archivo"
    info "Respaldo guardado en $archivo"
}

# Antes de reconstruir la API (que al arrancar aplica las migraciones
# pendientes) se respalda la base, si ya tiene datos. En una instalación
# nueva no hay nada que respaldar.
respaldar_antes_de_actualizar() {
    local tablas
    iniciar_db
    tablas="$(compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = '"'"'public'"'"'"' </dev/null 2>/dev/null | tr -d '[:space:]')"
    if [ -n "$tablas" ] && [ "$tablas" != "0" ]; then
        info "Respaldando la base antes de actualizar (las migraciones se aplican al arrancar la API)..."
        respaldar_db "pre_actualizacion"
    fi
}

# Ejecuta manage.py dentro del contenedor. -T evita asignar TTY para que la
# entrada estándar pueda redirigirse.
api_manage() {
    # Ejecuta manage.py dentro del contenedor de la API. "docker compose exec"
    # reenvía la entrada estándar: solo los comandos que leen una contraseña
    # (--password-stdin) la reciben; el resto usa /dev/null para no consumir
    # lo que el usuario escriba en la terminal.
    case " $* " in
        # Los comandos que leen una contraseña por stdin la reciben; el resto
        # usa /dev/null para no consumir lo que el usuario escriba después.
        *" --password-stdin "*) compose exec -T api python3 manage.py "$@" ;;
        *) compose exec -T api python3 manage.py "$@" </dev/null ;;
    esac
}

# Lectura de contraseña sin eco (-s), repetida para detectar errores de
# tipeo. No valida la política completa: eso lo hace la API; aquí solo se
# evita el caso obvio de una cadena vacía o dos entradas distintas.
pedir_password() {
    # Pide una contraseña dos veces sin eco y la deja en PASSWORD_INGRESADA.
    local p1 p2 minimo
    minimo="$(valor_env PASSWORD_MIN_LENGTH)"
    while true; do
        read -r -s -p "  Contraseña (mín. ${minimo:-8} caracteres, letras y números o símbolos): " p1; echo
        read -r -s -p "  Repetir contraseña: " p2; echo
        if [ -z "$p1" ]; then
            aviso "La contraseña no puede estar vacía."
        elif [ "$p1" != "$p2" ]; then
            aviso "Las contraseñas no coinciden."
        else
            PASSWORD_INGRESADA="$p1"
            return 0
        fi
    done
}

# Alta del administrador inicial. Reintenta hasta que manage.py acepte los
# datos (por ejemplo, si el email ya existe o la contraseña no cumple la
# política). La contraseña viaja por stdin, nunca como argumento.
crear_admin_interactivo() {
    local usuario email
    [ -t 0 ] || error "Se necesita una terminal interactiva para crear el administrador."
    echo ""
    echo "============================================================"
    echo "  Creación del administrador"
    echo "============================================================"
    while true; do
        read -r -p "  Usuario [admin]: " usuario
        usuario="${usuario:-admin}"
        read -r -p "  Email: " email
        pedir_password
        if printf '%s\n' "$PASSWORD_INGRESADA" | api_manage crear-admin --usuario "$usuario" --email "$email" --password-stdin; then
            unset PASSWORD_INGRESADA
            return 0
        fi
        unset PASSWORD_INGRESADA
        aviso "No se pudo crear el administrador. Intentá nuevamente."
    done
}

# Solo pide crear un admin si la base no tiene ninguno; así reiniciar la
# plataforma no vuelve a preguntar.
asegurar_admin() {
    if api_manage hay-admin >/dev/null 2>&1; then
        return 0
    fi
    info "La base no tiene ningún administrador."
    crear_admin_interactivo
}

# Busca el primer puerto libre desde el indicado (hasta 100 más) probando una
# conexión a 127.0.0.1. Se ejecuta con Python del host porque el arranque
# ocurre antes de que existan los contenedores.
buscar_puerto_libre() {
    python3 - "$1" <<'PY'
import socket, sys
start = int(sys.argv[1])
for port in range(start, start + 100):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", port)) != 0:
            print(port)
            break
else:
    print(start)
PY
}

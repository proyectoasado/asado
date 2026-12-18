#!/usr/bin/env bash
# =====================================================================
#  IDE Online C23 - Tareas de administración del servidor
#  Uso: ./gestionar.sh <comando> [argumentos]   (./gestionar.sh ayuda)
# =====================================================================
# Modo estricto: -e aborta ante cualquier fallo, -u trata una variable sin
# definir como error y -o pipefail propaga el fallo de cualquier etapa de una
# tubería (no solo del último comando).
set -euo pipefail

# comun.sh define ROOT_DIR/DATA_DIR/ENV_FILE, los helpers de salida y las
# funciones que crean el .env, esperan a la API y piden contraseñas.
source "$(dirname "${BASH_SOURCE[0]}")/scripts/comun.sh"
# Elige entre "docker compose" (plugin moderno) y "docker-compose" (binario
# viejo) y deja el arreglo COMPOSE listo para invocar en el resto del script.
detectar_compose

# Ayuda embebida como here-doc: evita problemas de escapado y queda disponible
# incluso si el script se copia solo. Es el comando por defecto.
ayuda() {
    cat <<'TXT'
Uso: ./gestionar.sh <comando> [argumentos]

Usuarios
  crear-admin                     Crea un nuevo administrador (pide los datos).
  reset-password [usuario]        Cambia la contraseña de un usuario (por defecto
                                  "admin") y cierra todas sus sesiones.
  cerrar-sesiones <usuario>       Cierra todas las sesiones abiertas del usuario.
  listar-usuarios [rol]           Lista usuarios; rol: student | teacher | admin.
  auditoria-claves [usuario]      Cambios de contraseña hechos por docentes,
                                  administradores o desde esta consola.

Cursos
  inscribir-csv <archivo.csv>     Inscribe estudiantes ya registrados a cursos.
                                  Columnas: email,curso_nombre_corto (cabecera
                                  opcional; separador "," o ";").

Códigos de registro (se piden al crear una cuenta desde el login)
  listar-codigos                  Lista los códigos, su estado y sus usos.
  crear-codigo <código> [descripción] [--vence AAAA-MM-DD] [--max-usos N]
  activar-codigo <código>
  desactivar-codigo <código>

Acceso y Códigos de Invitados (sesiones volátiles de 4 hs y 200 ejecuciones)
  listar-codigos-invitados        Lista los cupones de invitados y su cupo utilizado.
  crear-codigo-invitado <código> [max_usos] [descripción]
  telemetria-invitados [limite]   Muestra las ejecuciones de código C de invitados.
  purgar-invitados [horas]        Elimina invitados vencidos de la base (por defecto GUEST_SESSION_HOURS).

Bitácoras
  purgar-bitacoras [días]         Borra ejecuciones, acciones e inicios de sesión más viejos
                                  que N días (por defecto LOG_RETENTION_DAYS, 180). El
                                  servidor ya lo hace solo una vez por día.

Base de datos y versiones
  actualizar                      Respaldo + reconstrucción de las imágenes + migraciones.
                                  Es la forma de pasar a una versión nueva sin perder datos.
  migraciones                     Versión del sistema y estado de las migraciones de la base.
  migrar                          Respaldo + aplica las migraciones pendientes sin reiniciar.
  backup-db                       Guarda un respaldo comprimido en datos_docker/backups/.
  restaurar-db <archivo.sql.gz>   Reemplaza la base actual por un respaldo.

Servicios
  estado                          Estado de los contenedores.
  logs [servicio]                 Logs en vivo (frontend, api, db o redis).
  reiniciar [servicio]            Reinicia todos los servicios o uno.
  detener                         Detiene los servicios (conserva los datos).
  reinstalar [--borrar-env]       BORRA contenedores, imágenes y datos_docker/
                                  para dejar el sistema recién instalado. Con
                                  --borrar-env también elimina .env (se generan
                                  secretos nuevos). Luego: ./start_docker.sh
TXT
}

# Varios comandos delegan en manage.py dentro del contenedor. Antes se comprueba
# que la API esté corriendo para dar un error claro en lugar de uno de Docker.
requiere_api() {
    [ -n "$(compose ps -q --status running api 2>/dev/null)" ] \
        || error "La API no está en ejecución. Iniciala con ./start_docker.sh"
}

# Confirmación para operaciones destructivas: exige terminal interactiva y que
# el usuario escriba exactamente la palabra pedida (RESTAURAR, BORRAR, etc.).
# Así un script no puede confirmar por accidente con una entrada vacía.
confirmar() {
    # confirmar "<mensaje>" "<palabra>"
    local respuesta
    [ -t 0 ] || error "Se necesita una terminal interactiva para confirmar."
    echo "$1"
    read -r -p "Escribí $2 para confirmar: " respuesta
    [ "$respuesta" = "$2" ] || error "Operación cancelada."
}

# El primer argumento selecciona el subcomando; el resto queda en "$@" para
# cada rama. Sin argumentos se muestra la ayuda.
COMANDO="${1:-ayuda}"
shift || true

case "$COMANDO" in
    ayuda|-h|--help|help)
        ayuda
        ;;

    # Alta interactiva de un administrador: pide usuario, email y contraseña
    # (con confirmación) y los envía a manage.py por stdin.
    crear-admin)
        requiere_api
        crear_admin_interactivo
        ;;

    # Cambio de contraseña de un usuario (por defecto "admin"). La clave se
    # pasa por stdin (--password-stdin) para que no quede en el historial de
    # procesos ni en los argumentos del contenedor. manage.py además cierra
    # todas las sesiones del usuario.
    reset-password|resetear-clave)
        requiere_api
        [ -t 0 ] || error "Se necesita una terminal interactiva."
        USUARIO="${1:-admin}"
        info "Nueva contraseña para '$USUARIO':"
        pedir_password
        printf '%s\n' "$PASSWORD_INGRESADA" | api_manage reset-password --usuario "$USUARIO" --password-stdin
        unset PASSWORD_INGRESADA
        ;;

    # Invalida todas las sesiones activas de un usuario (útil si se sospecha
    # que una cookie fue robada).
    cerrar-sesiones)
        requiere_api
        [ -n "${1:-}" ] || error "Indicá el usuario: ./gestionar.sh cerrar-sesiones <usuario>"
        api_manage cerrar-sesiones --usuario "$1"
        ;;

    # Listado de usuarios, opcionalmente filtrado por rol.
    listar-usuarios)
        requiere_api
        if [ -n "${1:-}" ]; then
            api_manage listar-usuarios --rol "$1"
        else
            api_manage listar-usuarios
        fi
        ;;

    # Historial de cambios de contraseña realizados por docentes, admins o
    # desde esta consola; sirve para auditar accesos.
    auditoria-claves)
        requiere_api
        if [ -n "${1:-}" ]; then
            api_manage auditoria-claves --usuario "$1"
        else
            api_manage auditoria-claves
        fi
        ;;

    # Inscribe estudiantes ya existentes en cursos a partir de un CSV. El
    # archivo se redirige por stdin (-T desactiva la TTY) para no montarlo en
    # el contenedor.
    inscribir-csv)
        requiere_api
        ARCHIVO="${1:-}"
        [ -f "$ARCHIVO" ] || error "Indicá un archivo CSV existente: ./gestionar.sh inscribir-csv <archivo.csv>"
        # El archivo se envía por la entrada estándar al contenedor.
        compose exec -T api python3 manage.py inscribir-csv < "$ARCHIVO"
        ;;

    # Códigos de registro: se piden al crear una cuenta desde el login.
    listar-codigos)
        requiere_api
        api_manage listar-codigos
        ;;

    # Crea un código con descripción opcional, vencimiento y máximo de usos.
    # El bucle traduce las opciones de la consola a los flags de manage.py y
    # corta ante cualquier opción desconocida.
    crear-codigo)
        requiere_api
        [ -n "${1:-}" ] || error "Uso: ./gestionar.sh crear-codigo <código> [descripción] [--vence AAAA-MM-DD] [--max-usos N]"
        CODIGO="$1"; shift
        ARGS=(--codigo "$CODIGO")
        if [ -n "${1:-}" ] && [[ "$1" != --* ]]; then
            ARGS+=(--descripcion "$1"); shift
        fi
        while [ $# -gt 0 ]; do
            case "$1" in
                --vence)    [ -n "${2:-}" ] || error "Falta la fecha de --vence."; ARGS+=(--vence "$2"); shift 2 ;;
                --max-usos) [ -n "${2:-}" ] || error "Falta el número de --max-usos."; ARGS+=(--max-usos "$2"); shift 2 ;;
                *) error "Opción desconocida: $1" ;;
            esac
        done
        api_manage crear-codigo "${ARGS[@]}"
        ;;

    # Habilita o deshabilita un código sin borrarlo, conservando su historial.
    activar-codigo|desactivar-codigo)
        requiere_api
        [ -n "${1:-}" ] || error "Indicá el código: ./gestionar.sh $COMANDO <código>"
        api_manage "$COMANDO" --codigo "$1"
        ;;

    # Comandos de gestión de invitados
    listar-codigos-invitados)
        requiere_api
        api_manage listar-codigos-invitados
        ;;

    crear-codigo-invitado)
        requiere_api
        [ -n "${1:-}" ] || error "Uso: ./gestionar.sh crear-codigo-invitado <código> [max_usos] [descripción]"
        CODIGO="$1"
        MAX_USOS="${2:-100}"
        DESC="${3:-}"
        api_manage crear-codigo-invitado --codigo "$CODIGO" --max-usos "$MAX_USOS" --descripcion "$DESC"
        ;;

    telemetria-invitados)
        requiere_api
        LIMITE="${1:-50}"
        api_manage telemetria-invitados --limite "$LIMITE"
        ;;

    purgar-invitados)
        requiere_api
        if [ -n "${1:-}" ]; then
            api_manage purgar-invitados --horas "$1"
        else
            api_manage purgar-invitados
        fi
        ;;

    purgar-bitacoras)
        requiere_api
        if [ -n "${1:-}" ]; then
            api_manage purgar-bitacoras --dias "$1"
        else
            api_manage purgar-bitacoras
        fi
        ;;

    # Respaldo lógico de PostgreSQL: pg_dump corre dentro del contenedor y la
    # salida se comprime en el host. El archivo queda con permisos 600 porque
    # contiene hashes de contraseñas y datos personales.
    backup-db)
        [ -n "$(compose ps -q --status running db 2>/dev/null)" ] || error "La base no está en ejecución."
        respaldar_db
        ;;

    # Versión del código y estado de las migraciones (dbmate status).
    migraciones)
        requiere_api
        info "Versión del sistema: $(cat "$ROOT_DIR/VERSION" 2>/dev/null || echo desconocida)"
        compose exec -T api /app/db/dbmate.sh status </dev/null
        ;;

    # Aplica las migraciones que trae la imagen actual sin reiniciar. En el
    # flujo normal no hace falta: la API migra al arrancar (actualizar).
    migrar)
        requiere_api
        respaldar_db "pre_migracion"
        compose exec -T api /app/db/dbmate.sh --no-dump-schema up </dev/null
        ;;

    # Pasar a una versión nueva del código: respaldo, reconstrucción de las
    # imágenes y arranque (la API aplica las migraciones pendientes). Si una
    # migración falla, la API no arranca y el respaldo queda para restaurar.
    actualizar)
        completar_env
        preparar_directorios
        respaldar_antes_de_actualizar
        compose up --build -d
        esperar_api
        compose exec -T api /app/db/dbmate.sh status </dev/null
        info "Actualizado a la versión $(cat "$ROOT_DIR/VERSION" 2>/dev/null || echo desconocida)."
        ;;

    # Restauración destructiva: reemplaza TODA la base. Se pide confirmación,
    # se detiene la API para que no escriba durante la restauración, se aplica
    # el SQL con ON_ERROR_STOP y luego se vacía Redis porque las sesiones
    # abiertas pueden apuntar a usuarios que ya no existen.
    restaurar-db)
        ARCHIVO="${1:-}"
        [ -f "$ARCHIVO" ] || error "Indicá un archivo de respaldo existente (.sql.gz)."
        [ -n "$(compose ps -q --status running db 2>/dev/null)" ] || error "La base no está en ejecución."
        confirmar "Se reemplazará TODA la base actual por el contenido de $ARCHIVO." "RESTAURAR"
        # La API se detiene (no se elimina) para evitar escrituras y lecturas
        # inconsistentes mientras se reemplazan las tablas.
        compose stop api
        gunzip -c "$ARCHIVO" | compose exec -T db sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"'
        compose start api
        # Las sesiones abiertas pueden apuntar a usuarios que ya no existen.
        # Se invalida todo el espacio de sesiones: los IDs guardados en Redis
        # dejan de ser válidos tras restaurar una base distinta.
        compose exec -T redis sh -c 'valkey-cli FLUSHDB' >/dev/null </dev/null
        info "Base restaurada. Se cerraron todas las sesiones."
        ;;

    # Estado de los contenedores del proyecto.
    estado)
        compose ps
        ;;

    # Logs en vivo; sin argumento muestra todos los servicios.
    logs)
        compose logs -f ${1:+"$1"}
        ;;

    # Reinicia todos los servicios o solo el indicado.
    reiniciar)
        compose restart ${1:+"$1"}
        ;;

    # Detiene los contenedores sin borrar volúmenes ni datos_docker/.
    detener)
        compose down
        info "Servicios detenidos (los datos se conservan en datos_docker/)."
        ;;

    # Reinstalación completa: elimina contenedores, imágenes locales y todos
    # los datos (base, sesiones y respaldos). Con --borrar-env también borra
    # .env, de modo que la próxima ejecución genere secretos nuevos.
    reinstalar)
        BORRAR_ENV=0
        [ "${1:-}" = "--borrar-env" ] && BORRAR_ENV=1
        MENSAJE="Se eliminarán los contenedores, las imágenes y TODOS los datos en datos_docker/ (base, sesiones y respaldos)."
        [ "$BORRAR_ENV" = 1 ] && MENSAJE="$MENSAJE También se eliminará .env."
        confirmar "$MENSAJE" "BORRAR"
        # --rmi local borra solo las imágenes construidas por este proyecto.
        # || true permite continuar si algo ya estaba detenido o no existía.
        compose down --rmi local --remove-orphans || true
        if [ -d "$DATA_DIR" ]; then
            # Los archivos pertenecen a los usuarios de los contenedores
            # (postgres, redis): se borran desde un contenedor.
            # Los archivos de postgres/redis pertenecen a UIDs de los
            # contenedores; borrarlos desde el host requeriría root. Se monta
            # el directorio en un contenedor efímero y se vacía desde adentro.
            docker run --rm -v "$DATA_DIR":/datos alpine:3.20 sh -c 'rm -rf /datos/* /datos/.[!.]* 2>/dev/null; true'
            rmdir "$DATA_DIR" 2>/dev/null || true
        fi
        if [ "$BORRAR_ENV" = 1 ]; then
            rm -f "$ENV_FILE"
        fi
        info "Sistema eliminado. Ejecutá ./start_docker.sh para una instalación limpia."
        ;;

    # Cualquier subcomando no reconocido muestra la ayuda y sale con error.
    *)
        aviso "Comando desconocido: $COMANDO"
        ayuda
        exit 1
        ;;
esac

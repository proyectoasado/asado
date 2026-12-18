#!/usr/bin/env bash
# =====================================================================
#  IDE Online C23 - Fundamentos de Programación
#  Instala / inicia la plataforma con Docker Compose.
#
#  Uso:
#    ./start_docker.sh          Construye e inicia todos los servicios.
#                               En la primera ejecución crea .env con
#                               secretos aleatorios, las carpetas de datos y
#                               pide los datos del administrador.
#    ./start_docker.sh stop     Detiene los servicios.
#    ./start_docker.sh logs     Muestra los logs en vivo.
#
#  Para otras tareas (resetear la clave del admin, backups, reinstalar):
#    ./gestionar.sh ayuda
# =====================================================================
# Modo estricto: cualquier comando que falle detiene el arranque, las variables
# sin definir son error y una tubería falla si falla cualquiera de sus partes.
set -euo pipefail

# comun.sh aporta las rutas del proyecto, los mensajes y las funciones de
# preparación (crear .env, completar variables, esperar la API, admin inicial).
source "$(dirname "${BASH_SOURCE[0]}")/scripts/comun.sh"
# Deja configurado el comando de Compose disponible en el host.
detectar_compose

# Sin argumentos se asume "up"; las acciones de parada y logs se resuelven
# antes de tocar el entorno o los datos.
ACCION="${1:-up}"

case "$ACCION" in
    # Parada ordenada: conserva los bind mounts de datos_docker/.
    stop|down)
        info "Deteniendo servicios..."
        compose down
        info "Servicios detenidos (los datos se conservan en datos_docker/)."
        exit 0
        ;;
    # Sigue los logs de todos los servicios hasta Ctrl+C.
    logs)
        compose logs -f
        exit 0
        ;;
    # "up" y "start" continúan con la preparación del entorno.
    up|start)
        ;;
    # Acción inválida: se aborta antes de modificar nada.
    *)
        error "Acción desconocida: $ACCION (usá: up, stop o logs)."
        ;;
esac

# Preparación idempotente del entorno:
# 1. Si no hay .env, se crea desde .env.example con secretos aleatorios.
# 2. Se agregan variables nuevas que falten en .env (actualizaciones).
# 3. Se crean los directorios persistentes con permisos restrictivos.
crear_env_si_falta
completar_env
preparar_directorios

echo "============================================================"
echo "  Iniciando IDE Online C23 (frontend, API, PostgreSQL, Redis)"
echo "============================================================"

# Si la base ya tiene datos, se respalda antes de reconstruir: la API aplica
# las migraciones pendientes al arrancar (ver api/docker-entrypoint.sh).
respaldar_antes_de_actualizar

# Construye las imágenes y levanta todo en segundo plano. El frontend publica
# el puerto APP_PORT; la API, PostgreSQL y Redis quedan en redes internas.
compose up --build -d
# Espera el healthcheck de la API (hasta ~3 minutos) y muestra los logs si no
# llega a "healthy".
esperar_api
# Si la base no tiene ningún administrador, pide los datos por consola. Es lo
# que permite usar la plataforma en el primer arranque.
asegurar_admin

# Lee el puerto realmente publicado desde .env (puede haber cambiado si el
# 8080 estaba ocupado) para mostrarlo en el resumen final.
PUERTO="$(valor_env APP_PORT)"
echo ""
echo "============================================================"
echo "  ¡IDE Online C23 iniciado con éxito!"
echo ""
echo "  👉 Acceso: http://localhost:${PUERTO:-8080}"
echo ""
echo "  Comandos útiles:"
echo "    • Ver logs:            ./start_docker.sh logs"
echo "    • Detener todo:        ./start_docker.sh stop"
echo "    • Administración:      ./gestionar.sh ayuda"
echo "============================================================"

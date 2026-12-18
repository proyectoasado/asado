"""
Configuración del sistema.

Carga las variables de un archivo ``.env`` (lector nativo, sin dependencias
externas) y expone las constantes que usa el resto del backend.

Las variables ya definidas en el entorno del proceso tienen prioridad sobre
las del archivo ``.env``; así Docker, systemd o la línea de comandos pueden
sobrescribir cualquier valor.
"""

import os
import re
import zoneinfo
import secrets
from pathlib import Path
from typing import Dict, List, Optional

# BASE_DIR = carpeta "api/"; REPO_DIR = raíz del repositorio.
BASE_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BASE_DIR.parent
LIB_DIR = BASE_DIR / "lib"
# Migraciones de dbmate: la API verifica al arrancar que estén todas aplicadas.
MIGRATIONS_DIR = BASE_DIR / "db" / "migrations"


# --------------------------------------------------------------------
# LECTOR DE .env
# --------------------------------------------------------------------
def _parse_env_value(raw: str) -> str:
    """Convierte el texto a la derecha del ``=`` en el valor final.

    Hay dos formatos posibles:

    - Entre comillas (simples o dobles): se respeta todo el contenido y, en
      comillas dobles, se interpretan las secuencias de escape habituales
      (``\\n``, ``\\t``, ``\\"`` y ``\\\\``). Es lo que se usa para secretos o
      valores con espacios.
    - Sin comillas: se recorta el espacio y se descarta un comentario final
      del tipo ``VAR=valor  # nota``. El ``#`` solo se considera comentario
      cuando está precedido por un espacio, para no romper valores como
      ``PASSWORD=a#b``.
    """
    value = raw.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
        quote = value[0]
        value = value[1:-1]
        if quote == '"':
            value = (
                value.replace("\\n", "\n")
                .replace("\\t", "\t")
                .replace('\\"', '"')
                .replace("\\\\", "\\")
            )
        return value
    # Comentario al final de la línea en valores sin comillas: VAR=x  # nota
    if " #" in value:
        value = value.split(" #", 1)[0].rstrip()
    return value


def parse_env_file(path: Path) -> Dict[str, str]:
    """Interpreta un archivo .env con el formato ``CLAVE=valor``.

    Soporta líneas vacías, comentarios (``#``), el prefijo ``export`` y
    valores entre comillas simples o dobles.
    """
    values: Dict[str, str] = {}
    # Un .env ausente o ilegible no es un error fatal: la aplicación puede
    # funcionar solo con variables de entorno del proceso. Se devuelve un
    # diccionario vacío y el arranque fallará más adelante si falta algo
    # imprescindible (por ejemplo DATABASE_URL).
    try:
        content = path.read_text(encoding="utf-8")
    except (FileNotFoundError, IsADirectoryError, PermissionError):
        return values

    for line in content.splitlines():
        # Se ignoran líneas vacías y comentarios completos.
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        # Se acepta el prefijo "export " para que el mismo archivo sirva con
        # `source .env` en la shell.
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        if "=" not in line:
            continue
        # Solo se parte por el primer "=": el valor puede contener "="
        # (por ejemplo una URL con parámetros).
        key, raw_value = line.split("=", 1)
        key = key.strip()
        # Validación conservadora del nombre: letras, números y guion bajo.
        # Evita que un archivo malicioso inyecte claves con caracteres raros
        # en os.environ.
        if not key or not key.replace("_", "").isalnum():
            continue
        values[key] = _parse_env_value(raw_value)
    return values


def load_env_file(path: Optional[Path] = None, override: bool = False) -> Dict[str, str]:
    """Carga el archivo .env en ``os.environ`` y devuelve lo leído."""
    # Orden de búsqueda: ruta explícita, ``ENV_FILE``, ``.env`` de la raíz del
    # repositorio y, por último, ``api/.env`` (útil para ejecutar la API sola).
    # Por defecto no pisa variables ya presentes en el entorno; así Docker o
    # ``VAR=x python3 server.py`` tienen prioridad sobre el archivo.
    if path:
        env_path = Path(path)
    elif os.environ.get("ENV_FILE"):
        env_path = Path(os.environ["ENV_FILE"])
    else:
        # El .env vive en la raíz del repositorio (junto a docker-compose.yml);
        # también se acepta uno dentro de api/ para ejecutar la API sola.
        env_path = REPO_DIR / ".env"
        if not env_path.exists():
            env_path = BASE_DIR / ".env"
    values = parse_env_file(env_path)
    # Se copia al entorno del proceso porque el resto de los módulos lee con
    # os.environ (y así también lo ven las librerías de terceros).
    for key, value in values.items():
        if override or key not in os.environ:
            os.environ[key] = value
    return values


# Se ejecuta al importar el módulo: cualquier `import backend.config` deja la
# configuración disponible antes de que se construya la aplicación Tornado.
load_env_file()


# --------------------------------------------------------------------
# LECTURA TIPADA DE VARIABLES
# --------------------------------------------------------------------
def env_str(name: str, default: str = "") -> str:
    """Lee una variable de texto y recorta espacios (None → default)."""
    value = os.environ.get(name)
    return default if value is None else value.strip()


def env_int(name: str, default: int, minimum: Optional[int] = None) -> int:
    """Lee un entero tolerante a errores de configuración.

    Un valor no numérico no aborta el arranque: se avisa por consola y se usa
    el default. ``minimum`` permite blindar límites inferiores (por ejemplo,
    que un timeout nunca quede en 0 o negativo).
    """
    raw = os.environ.get(name, "").strip()
    try:
        value = int(raw) if raw else default
    except ValueError:
        print(f"[config] Valor inválido para {name}={raw!r}; se usa {default}.")
        value = default
    if minimum is not None:
        value = max(minimum, value)
    return value


def env_bool(name: str, default: bool = False) -> bool:
    """Interpreta un booleano aceptando las formas usuales en español/inglés.

    Cualquier otro texto se considera False (salvo que la variable esté
    vacía, en cuyo caso se respeta el default).
    """
    raw = os.environ.get(name, "").strip().lower()
    if not raw:
        return default
    return raw in ("1", "true", "yes", "si", "sí", "on")


def env_list(name: str) -> List[str]:
    """Lee una lista separada por comas, descartando elementos vacíos."""
    raw = os.environ.get(name, "")
    return [item.strip() for item in raw.split(",") if item.strip()]


# --------------------------------------------------------------------
# SERVIDOR
# --------------------------------------------------------------------
# Frontend estático. En Docker lo sirve el contenedor de Nginx; en desarrollo
# la API sirve la carpeta dist compilada por Vite (npm run build), si existe.
STATIC_DIR = Path(env_str("STATIC_DIR") or (REPO_DIR / "frontend" / "dist"))
PORT = env_int("PORT", 8080, minimum=1)
BIND_ADDRESS = env_str("BIND_ADDRESS", "0.0.0.0")
# Si el puerto está ocupado, probar los siguientes (útil en desarrollo).
PORT_AUTO_INCREMENT = env_bool("PORT_AUTO_INCREMENT", True)

# Cookies firmadas. Si no se define, se genera una aleatoria en cada inicio
# (las sesiones dejan de ser válidas al reiniciar el servidor).
COOKIE_SECRET = env_str("COOKIE_SECRET")
# Marcar la cookie de sesión como "Secure" (solo HTTPS). Activar en producción.
COOKIE_SECURE = env_bool("COOKIE_SECURE", False)
SESSION_COOKIE_NAME = "c23_session"
# Almacén de sesiones. Con REDIS_URL (redis://:clave@host:6379/0) las sesiones
# se guardan en Redis: sobreviven a reinicios de la API y se comparten entre
# varias instancias. Vacío = en memoria (solo desarrollo).
REDIS_URL = env_str("REDIS_URL")
# Duración máxima de una sesión y tiempo máximo de inactividad.
SESSION_MAX_AGE_HOURS = env_int("SESSION_MAX_AGE_HOURS", 6, minimum=1)
SESSION_IDLE_MINUTES = env_int("SESSION_IDLE_MINUTES", 120, minimum=5)

# Confiar en cabeceras de proxy (CF-Connecting-IP, X-Real-IP, X-Forwarded-For)
# para obtener la IP real del cliente. Activar SOLO si el servidor está detrás
# de un proxy inverso de confianza; de lo contrario un atacante podría
# falsificar su IP y evadir el bloqueo por intentos fallidos.
TRUST_PROXY_HEADERS = env_bool("TRUST_PROXY_HEADERS", False)

# Orígenes permitidos para el WebSocket (separados por coma). Vacío = solo el
# mismo host que sirve la página.
ALLOWED_ORIGINS = env_list("ALLOWED_ORIGINS")

# Tamaño máximo del cuerpo de una petición HTTP y de un mensaje WebSocket.
# MAX_BODY_SIZE_MB protege la memoria del servidor (Tornado corta la lectura);
# MAX_FILE_SIZE_KB es el límite lógico de un archivo del IDE y MAX_FILES_PER_USER
# evita que un usuario agote el almacenamiento con miles de entradas.
MAX_BODY_SIZE_MB = env_int("MAX_BODY_SIZE_MB", 2, minimum=1)
MAX_FILE_SIZE_KB = env_int("MAX_FILE_SIZE_KB", 512, minimum=1)
MAX_FILES_PER_USER = env_int("MAX_FILES_PER_USER", 1000, minimum=10)

# --------------------------------------------------------------------
# BASE DE DATOS
# --------------------------------------------------------------------
# PostgreSQL (obligatorio). En Docker Compose se arma con las variables POSTGRES_*.
DATABASE_URL = env_str("DATABASE_URL")
# Conexiones simultáneas de la API a PostgreSQL (max_connections de
# PostgreSQL es 100). Si están todas en uso, un pedido espera hasta
# DB_POOL_TIMEOUT_SECONDS y, si no se libera ninguna, responde 503 "sistema
# sobrecargado" en lugar de fallar en el acto.
DB_POOL_MAX = env_int("DB_POOL_MAX", 20, minimum=2)
DB_POOL_TIMEOUT_SECONDS = env_int("DB_POOL_TIMEOUT_SECONDS", 10, minimum=1)
# Hilos para tareas bloqueantes (consultas, hash de contraseñas). Uno menos
# que el pool: junto con el hilo principal nunca piden más conexiones que las
# que hay.
API_THREADS = max(1, DB_POOL_MAX - 1)

# Usuarios de demostración (alumno1, alumno2, docente1 y admin/admin123).
# NUNCA activar en producción.
SEED_DEMO_USERS = env_bool("SEED_DEMO_USERS", False)

# Administrador inicial (opcional): se crea al iniciar solo si la base no tiene
# ningún administrador Y se define INITIAL_ADMIN_PASSWORD. En Docker conviene
# dejarla vacía y crear el admin con ./start_docker.sh o ./gestionar.sh, así la
# contraseña nunca queda escrita en un archivo.
INITIAL_ADMIN_USERNAME = env_str("INITIAL_ADMIN_USERNAME", "admin")
INITIAL_ADMIN_EMAIL = env_str("INITIAL_ADMIN_EMAIL", "admin@localhost")
INITIAL_ADMIN_PASSWORD = env_str("INITIAL_ADMIN_PASSWORD")

# --------------------------------------------------------------------
# IDE
# --------------------------------------------------------------------
MAX_OPEN_FILES = env_int("MAX_OPEN_FILES", 5, minimum=1)
ALLOW_REGISTRATION = env_bool("ALLOW_REGISTRATION", True)

# --------------------------------------------------------------------
# INVITADOS Y BITÁCORAS
# --------------------------------------------------------------------
# Duración de la sesión de invitado (desde el ingreso, sin renovarse con la
# actividad) y cupo de ejecuciones del IDE por código y dispositivo. El cupo se
# cuenta en la base (execution_logs), así que no se reinicia al refrescar, con
# otra pestaña ni al volver a entrar. Las apps con backend propio tienen su
# propio cupo (ver el catálogo, backend/platform/apps.py).
GUEST_SESSION_HOURS = env_int("GUEST_SESSION_HOURS", 4, minimum=1)
GUEST_MAX_EXECUTIONS = env_int("GUEST_MAX_EXECUTIONS", 200, minimum=1)
# --------------------------------------------------------------------
# GATEWAY DE APPS (docs/GATEWAY_APPS.md)
# --------------------------------------------------------------------
# Las apps con backend propio (por ejemplo, Pampero SQL) reciben las
# peticiones de /api/apps/<app>/* a través de la API de asado, que verifica la
# sesión y la app y les agrega la identidad firmada con este secreto. Vacío:
# el gateway queda apagado y esas apps responden 503.
APP_GATEWAY_SECRET = env_str("APP_GATEWAY_SECRET")
# Tiempo máximo de respuesta de un backend de app.
APP_GATEWAY_TIMEOUT_SECONDS = env_int("APP_GATEWAY_TIMEOUT_SECONDS", 30, minimum=1)
# Peticiones por minuto de cada usuario a cada app (además de los límites
# propios de la app).
APP_GATEWAY_RATE_PER_MINUTE = env_int("APP_GATEWAY_RATE_PER_MINUTE", 120, minimum=1)
# Tamaño máximo de una respuesta de un backend de app.
APP_GATEWAY_MAX_RESPONSE_MB = env_int("APP_GATEWAY_MAX_RESPONSE_MB", 10, minimum=1)

# Pampero SQL (apps/pampero-sql): URL interna de su backend. Vacía, la app no
# está desplegada y no aparece en asado. Cupo de consultas de un invitado por
# código y dispositivo (D13).
PAMPERO_SQL_API_URL = env_str("PAMPERO_SQL_API_URL")
PAMPERO_SQL_GUEST_MAX_QUERIES = env_int("PAMPERO_SQL_GUEST_MAX_QUERIES", 500, minimum=1)

# Visualizador Algoritmos y Estructuras (apps/visualizador-ae): URL interna de
# su backend. Vacía, la app no está desplegada y no aparece en asado. Cupo de
# guardados de un invitado por código y dispositivo.
VISUALIZADOR_AE_API_URL = env_str("VISUALIZADOR_AE_API_URL")
VISUALIZADOR_AE_GUEST_MAX_SAVES = env_int("VISUALIZADOR_AE_GUEST_MAX_SAVES", 200, minimum=1)

# Días que se conservan las bitácoras (ejecuciones, acciones e inicios de
# sesión). Una tarea diaria del servidor borra lo más antiguo; también se
# puede purgar a mano con ./gestionar.sh purgar-bitacoras.
LOG_RETENTION_DAYS = env_int("LOG_RETENTION_DAYS", 180, minimum=1)

# --------------------------------------------------------------------
# EJECUCIÓN DE PROGRAMAS (SANDBOX)
# --------------------------------------------------------------------
# Cuando el servidor corre como root (por ejemplo dentro de Docker), GCC y los
# programas se ejecutan con un UID/GID sin privilegios propio de cada usuario:
# SANDBOX_UID_BASE + (id_usuario % SANDBOX_UID_RANGE). Así un programa no puede
# leer los archivos temporales de otro estudiante ni los secretos del servidor.
# El rango por defecto entra en los 65536 UIDs de Docker sin privilegios.
SANDBOX_ENABLED = env_bool("SANDBOX_ENABLED", True)
SANDBOX_UID_BASE = env_int("SANDBOX_UID_BASE", 10000, minimum=1000)
SANDBOX_UID_RANGE = env_int("SANDBOX_UID_RANGE", 50000, minimum=1)
# El compilador y cada programa tienen dos relojes distintos:
# - COMPILE_TIMEOUT_SECONDS / RUN_TIMEOUT_SECONDS: tiempo de pared (wall clock)
#   controlado desde Python, que mata el proceso si se cuelga.
# - RUN_CPU_SECONDS: tiempo de CPU real, impuesto por el kernel con RLIMIT_CPU
#   (corta bucles infinitos incluso si el proceso no escribe salida).
# Los límites de memoria, procesos, archivos y salida evitan fugas y forks.
COMPILE_TIMEOUT_SECONDS = env_int("COMPILE_TIMEOUT_SECONDS", 20, minimum=1)
RUN_TIMEOUT_SECONDS = env_int("RUN_TIMEOUT_SECONDS", 120, minimum=1)
RUN_CPU_SECONDS = env_int("RUN_CPU_SECONDS", 5, minimum=1)
RUN_MEMORY_MB = env_int("RUN_MEMORY_MB", 128, minimum=16)
RUN_MAX_PROCESSES = env_int("RUN_MAX_PROCESSES", 32, minimum=1)
RUN_MAX_OUTPUT_KB = env_int("RUN_MAX_OUTPUT_KB", 1024, minimum=16)
MAX_CONCURRENT_RUNS_PER_USER = env_int("MAX_CONCURRENT_RUNS_PER_USER", 1, minimum=1)
# Programas vivos a la vez en todo el servidor (compilando, ejecutando o
# esperando que el alumno escriba). Uno esperando entrada usa ~1,5 MB y nada
# de CPU, por eso el límite es alto.
MAX_CONCURRENT_RUNS = env_int("MAX_CONCURRENT_RUNS", 150, minimum=1)
# Compilaciones simultáneas (lo que más CPU usa). 0 = 2 por núcleo disponible
# para el contenedor. Las que exceden esperan en cola hasta
# COMPILE_QUEUE_TIMEOUT_SECONDS; después se informa "sistema sobrecargado".
MAX_CONCURRENT_COMPILES = env_int("MAX_CONCURRENT_COMPILES", 0, minimum=0)
COMPILE_QUEUE_TIMEOUT_SECONDS = env_int("COMPILE_QUEUE_TIMEOUT_SECONDS", 15, minimum=1)
# Sin red para GCC y los programas (filtro seccomp). Si está activo y el
# filtro no se puede cargar, no se ejecuta nada (falla cerrado).
SANDBOX_NETWORK_FILTER = env_bool("SANDBOX_NETWORK_FILTER", True)

# --------------------------------------------------------------------
# WEBSOCKET
# --------------------------------------------------------------------
# Ping cada WS_PING_INTERVAL_SECONDS: detecta y libera conexiones muertas
# (pestañas cerradas sin aviso, cortes de red).
WS_PING_INTERVAL_SECONDS = env_int("WS_PING_INTERVAL_SECONDS", 30, minimum=5)
# Terminales (pestañas) abiertas a la vez por usuario.
MAX_WS_PER_USER = env_int("MAX_WS_PER_USER", 6, minimum=1)

# --------------------------------------------------------------------
# SEGURIDAD DE AUTENTICACIÓN
# --------------------------------------------------------------------
# Turnstile queda activo solo si están las dos claves: el frontend recibe la
# site key en /api/config y el backend valida el token contra Cloudflare. Sin
# claves, la verificación se omite para no bloquear desarrollo ni tests.
CLOUDFLARE_TURNSTILE_SITE_KEY = env_str("CLOUDFLARE_TURNSTILE_SITE_KEY")
CLOUDFLARE_TURNSTILE_SECRET_KEY = env_str("CLOUDFLARE_TURNSTILE_SECRET_KEY")
TURNSTILE_ENABLED = bool(CLOUDFLARE_TURNSTILE_SITE_KEY and CLOUDFLARE_TURNSTILE_SECRET_KEY)
TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

# Captcha de los formularios públicos: altcha (libre, lo verifica esta API,
# sin terceros), turnstile (Cloudflare, requiere las claves de arriba) o
# none. Por defecto altcha, salvo instalaciones que ya tenían Turnstile.
CAPTCHA_PROVIDER = env_str("CAPTCHA_PROVIDER", "turnstile" if TURNSTILE_ENABLED else "altcha").lower()
if CAPTCHA_PROVIDER not in ("altcha", "turnstile", "none"):
    print(f"[config] CAPTCHA_PROVIDER={CAPTCHA_PROVIDER!r} inválido; se usa altcha.")
    CAPTCHA_PROVIDER = "altcha"
if CAPTCHA_PROVIDER == "turnstile" and not TURNSTILE_ENABLED:
    print("[config] CAPTCHA_PROVIDER=turnstile sin claves de Turnstile; se usa altcha.")
    CAPTCHA_PROVIDER = "altcha"
# Clave para firmar los desafíos ALTCHA (si falta, se deriva de COOKIE_SECRET).
# Sin ninguna de las dos se genera una al azar (vale mientras corra el proceso).
CAPTCHA_SECRET = (env_str("CAPTCHA_SECRET") or (("altcha:" + COOKIE_SECRET) if COOKIE_SECRET else "")
                  or secrets.token_hex(32))
CAPTCHA_CHALLENGE_SECONDS = env_int("CAPTCHA_CHALLENGE_SECONDS", 600, minimum=60)

# --------------------------------------------------------------------
# NOTIFICACIONES POR MAIL (SMTP)
# --------------------------------------------------------------------
# Opcionales. Sin SMTP_HOST, MAIL_FROM o PUBLIC_BASE_URL no se intenta enviar
# ningún mail: el registro no pide verificación, no hay "Olvidé mi
# contraseña" y las respuestas a tickets se mandan desde el correo del
# administrador. PUBLIC_BASE_URL es la dirección pública del IDE (por
# ejemplo https://ide.ejemplo.edu.ar) y se usa para armar los enlaces de los
# mails; nunca se toma del encabezado Host de la petición.
SMTP_HOST = env_str("SMTP_HOST")
SMTP_PORT = env_int("SMTP_PORT", 587, minimum=1)
SMTP_USER = env_str("SMTP_USER")
SMTP_PASSWORD = env_str("SMTP_PASSWORD")
# starttls (puerto 587), ssl (puerto 465) o none (solo redes internas).
SMTP_SECURITY = env_str("SMTP_SECURITY", "starttls").lower()
SMTP_TIMEOUT_SECONDS = env_int("SMTP_TIMEOUT_SECONDS", 15, minimum=1)
MAIL_FROM = env_str("MAIL_FROM")
MAIL_FROM_NAME = env_str("MAIL_FROM_NAME", "asado")

# Zona horaria de la plataforma: las fechas se guardan con zona (timestamptz)
# y se muestran, se filtran por día y vencen (los códigos "hasta el día X")
# en esta zona. Nombre IANA; inválido, se usa el valor por defecto.
DEFAULT_TIMEZONE = "America/Argentina/Buenos_Aires"
TIMEZONE = env_str("TIMEZONE", DEFAULT_TIMEZONE) or DEFAULT_TIMEZONE
try:
    TZINFO = zoneinfo.ZoneInfo(TIMEZONE)
except (zoneinfo.ZoneInfoNotFoundError, ValueError):
    print(f"[config] TIMEZONE={TIMEZONE!r} inválida; se usa {DEFAULT_TIMEZONE}.")
    TIMEZONE = DEFAULT_TIMEZONE
    TZINFO = zoneinfo.ZoneInfo(TIMEZONE)

# Código fuente de la versión que corre en este servidor. La AGPL exige
# ofrecerlo a quienes usan el servicio por la red: si modificás asado,
# apuntalo a tu repositorio. Vacía, la interfaz no muestra el enlace
# "Código fuente".
SOURCE_CODE_URL = env_str("SOURCE_CODE_URL")
# Email al que se piden los códigos de registro: el inicio sin sesión muestra
# la sección "Solicitá un código de registro". Vacío (o inválido), no se
# muestra.
REGISTRATION_CONTACT_EMAIL = env_str("REGISTRATION_CONTACT_EMAIL")
if REGISTRATION_CONTACT_EMAIL and not re.fullmatch(r"[^@\s<>\"']+@[^@\s<>\"']+\.[^@\s<>\"']+",
                                                    REGISTRATION_CONTACT_EMAIL):
    REGISTRATION_CONTACT_EMAIL = ""
# Si está definido, recibe un aviso por cada ticket de soporte nuevo.
SUPPORT_NOTIFY_EMAIL = env_str("SUPPORT_NOTIFY_EMAIL")
PUBLIC_BASE_URL = env_str("PUBLIC_BASE_URL").rstrip("/")
MAIL_ENABLED = bool(SMTP_HOST and MAIL_FROM and PUBLIC_BASE_URL)

# Vigencia de los enlaces enviados por mail.
EMAIL_VERIFY_HOURS = env_int("EMAIL_VERIFY_HOURS", 24, minimum=1)
PASSWORD_RESET_MINUTES = env_int("PASSWORD_RESET_MINUTES", 60, minimum=5)

# Formulario de soporte: tickets por IP por hora (anti-spam, además del
# captcha).
SUPPORT_MAX_TICKETS_PER_HOUR = env_int("SUPPORT_MAX_TICKETS_PER_HOUR", 5, minimum=1)

AUTH_MAX_FAILED_ATTEMPTS = env_int("AUTH_MAX_FAILED_ATTEMPTS", 5, minimum=1)
# Límite por IP: más alto que el de usuario porque en un laboratorio muchos
# estudiantes comparten la misma IP pública (NAT).
AUTH_MAX_FAILED_ATTEMPTS_PER_IP = env_int("AUTH_MAX_FAILED_ATTEMPTS_PER_IP", 30, minimum=1)
AUTH_LOCKOUT_MINUTES = env_int("AUTH_LOCKOUT_MINUTES", 15, minimum=1)

PASSWORD_MIN_LENGTH = env_int("PASSWORD_MIN_LENGTH", 8, minimum=6)
PASSWORD_MAX_LENGTH = 128

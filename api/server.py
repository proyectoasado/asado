#!/usr/bin/env python3
"""
Servidor IDE Online C23 (punto de entrada).

- Autenticación con sesiones, roles y bloqueo por intentos fallidos.
- Árbol de archivos persistido en PostgreSQL.
- Compilación transparente de C23 con utilidades.h pre-enlazada.
- Terminal interactiva en Linux PTY vía WebSockets.

La lógica vive en el paquete ``backend``; este archivo solo ensambla la
aplicación Tornado. La configuración se lee de variables de entorno o del
archivo ``.env`` (ver ``.env.example``).
"""

import concurrent.futures
import secrets
import sys

import tornado.ioloop
import tornado.web

from backend import config
from backend.apps.ide import capacity
from backend.database import Database
from backend.apps.ide.handlers import admin as ide_admin, files, shared_files
from backend.platform.handlers import admin, app_admin, auth, courses, gateway, support, system
from backend.platform.handlers.base import apply_security_headers
from backend.apps.ide.handlers.websocket import GCC_BIN, NETWORK_FILTER_ON, SANDBOX_ACTIVE, CExecutionWebSocket
from backend.sessions import sessions
from backend.version import __version__


class StaticHandler(tornado.web.StaticFileHandler):
    """Archivos estáticos con cabeceras de seguridad.

    El HTML, JS y CSS se revalidan siempre para que los cambios de una nueva
    versión lleguen a los navegadores sin tener que limpiar la caché.
    """

    def set_default_headers(self):
        # Se aplican a todas las respuestas estáticas: evita el sniffing de
        # tipos MIME, el framing (clickjacking), la fuga de Referer y el uso
        # de cámara/micrófono/geolocalización desde la página.
        apply_security_headers(self)
        # CSP mínima para estáticos: la página no puede ser embebida en un
        # iframe ajeno ni cargar plugins/base alternativos. No se restringe
        # script-src porque Monaco y las librerías WASM se cargan desde CDN.
        self.set_header("Content-Security-Policy",
                        "frame-ancestors 'none'; object-src 'none'; base-uri 'self'")

    def set_extra_headers(self, path):
        # no-cache obliga a revalidar (ETag) en cada carga: el estudiante
        # recibe siempre la última versión del frontend.
        self.set_header("Cache-Control", "no-cache")


def make_app(db: Database = None) -> tornado.web.Application:
    # La base se crea antes de aceptar tráfico: Database() valida DATABASE_URL,
    # aplica el esquema/migraciones y crea los usuarios iniciales si corresponde.
    db = db or Database()
    cookie_secret = config.COOKIE_SECRET
    # Tornado firma las cookies de sesión con este secreto. Sin él se genera
    # uno efímero: la app funciona, pero todas las sesiones se invalidan al
    # reiniciar (por eso en producción es obligatorio definirlo).
    if not cookie_secret:
        print("[IDE C23] ⚠ COOKIE_SECRET no está definido: se genera uno aleatorio "
              "(las sesiones no sobreviven a un reinicio).")
        cookie_secret = secrets.token_hex(32)

    # Los mismos límites se aplican al cuerpo HTTP y a los mensajes WebSocket
    # para que un cliente no pueda enviar payloads gigantes por ninguno de los
    # dos canales.
    max_body = config.MAX_BODY_SIZE_MB * 1024 * 1024

    # Tabla de rutas: la API vive bajo /api, la terminal interactiva en /ws y
    # los estáticos (solo en desarrollo) en la ruta comodín final.
    routes = [
            (r"/api/auth/login", auth.LoginHandler),
            (r"/api/auth/guest-login", auth.GuestLoginHandler),
            (r"/api/auth/register", auth.RegisterHandler),
            (r"/api/auth/me", auth.MeHandler),
            (r"/api/auth/logout", auth.LogoutHandler),
            (r"/api/auth/password", auth.ChangePasswordHandler),
            (r"/api/config", auth.ConfigHandler),
            (r"/api/captcha/challenge", auth.CaptchaChallengeHandler),
            (r"/api/auth/verify-email", auth.VerifyEmailHandler),
            (r"/api/auth/resend-verification", auth.ResendVerificationHandler),
            (r"/api/auth/forgot-password", auth.ForgotPasswordHandler),
            (r"/api/auth/reset-password", auth.ResetPasswordHandler),
            (r"/api/apps", auth.AppsHandler),
            (r"/api/apps/redeem", auth.RedeemAppCodeHandler),
            # Gateway: apps con backend propio (docs/GATEWAY_APPS.md).
            (r"/api/apps/([a-z0-9-]+)/(.*)", gateway.AppGatewayHandler),
            # Paneles de administración de las apps (por ahora, Pampero SQL).
            (r"/api/app-admin/([a-z0-9-]+)/me", app_admin.AppAdminMeHandler),
            (r"/api/app-admin/([a-z0-9-]+)/activity", app_admin.AppAdminActivityHandler),
            (r"/api/app-admin/([a-z0-9-]+)/activity/(\d+)", app_admin.AppAdminActivityDetailHandler),
            (r"/api/app-admin/([a-z0-9-]+)/users", app_admin.AppAdminUsersHandler),
            (r"/api/app-admin/([a-z0-9-]+)/users/(\d+)/app", app_admin.AppAdminUserAccessHandler),
            (r"/api/app-admin/([a-z0-9-]+)/users/(\d+)/password", app_admin.AppAdminUserPasswordHandler),
            (r"/api/app-admin/([a-z0-9-]+)/codes", app_admin.AppAdminCodesHandler),
            (r"/api/support", support.SupportTicketHandler),
            (r"/api/support/mine", support.MySupportTicketsHandler),
            (r"/api/admin/settings", admin.AdminSettingsHandler),
            (r"/api/admin/users/apps", admin.AdminUserAppsHandler),
            (r"/api/admin/users/app-admins", admin.AdminUserAppAdminsHandler),
            (r"/api/admin/apps", admin.AdminAppsHandler),
            (r"/api/admin/app-codes", admin.AdminAppCodesHandler),
            (r"/api/admin/guest-codes", admin.AdminGuestCodesHandler),
            (r"/api/admin/support", support.AdminSupportHandler),
            (r"/api/admin/support/(\d+)", support.AdminSupportTicketHandler),
            (r"/api/admin/blocks", support.AdminBlocksHandler),
            (r"/api/admin/users", admin.AdminUsersHandler),
            (r"/api/admin/users/reset-password", admin.AdminUserResetPasswordHandler),
            (r"/api/admin/users/login-history", admin.AdminUserLoginHistoryHandler),
            # Cursos de la plataforma (administración).
            (r"/api/admin/courses", courses.AdminCoursesHandler),
            (r"/api/admin/courses/teachers", courses.AdminCourseTeachersHandler),
            (r"/api/admin/courses/students", courses.AdminCourseStudentsHandler),
            (r"/api/admin/courses/codes", courses.AdminCourseCodesHandler),
            (r"/api/admin/courses/csv", courses.AdminCourseCsvHandler),
            # Administración del IDE Online C23.
            (r"/api/ide/admin/executions/(\d+)", ide_admin.AdminExecutionDetailHandler),
            (r"/api/admin/registration-codes", admin.AdminRegistrationCodesHandler),
            (r"/api/admin/system", system.AdminSystemHandler),
            (r"/api/admin/logs/([a-z-]+)", admin.AdminLogsHandler),
            (r"/api/courses/mine", courses.MyCoursesHandler),
            (r"/api/courses/join", courses.JoinCourseHandler),
            (r"/api/courses/student-password", courses.TeacherStudentPasswordHandler),
            (r"/api/shared-files", shared_files.SharedFilesHandler),
            (r"/api/shared-files/content", shared_files.SharedFileContentHandler),
            (r"/api/files", files.FilesHandler),
            (r"/api/files/content", files.FileContentHandler),
            (r"/api/folders", files.FoldersHandler),
            (r"/api/files/rename", files.RenameHandler),
            (r"/api/files/move", files.MoveHandler),
            (r"/api/templates/reset", files.ResetTemplatesHandler),
            (r"/api/download", files.DownloadHandler),
            (r"/api/files/download", files.DownloadHandler),
            (r"/ws", CExecutionWebSocket),
    ]
    # En producción el frontend lo sirve Nginx; en desarrollo, si la carpeta
    # del frontend existe, la API también lo sirve.
    if config.STATIC_DIR.is_dir():
        routes.append(
            (r"/(.*)", StaticHandler, {"path": str(config.STATIC_DIR), "default_filename": "index.html"})
        )

    return tornado.web.Application(
        routes,
        db=db,
        cookie_secret=cookie_secret,
        max_body_size=max_body,
        websocket_max_message_size=max_body,
        # Ping periódico: detecta y libera conexiones muertas. El navegador
        # responde solo (no hace falta código en el frontend).
        websocket_ping_interval=config.WS_PING_INTERVAL_SECONDS,
        websocket_ping_timeout=config.WS_PING_INTERVAL_SECONDS * 3,
        # debug/autoreload quedan apagados siempre: en producción no deben
        # exponerse trazas ni reiniciar el proceso al editar archivos.
        debug=False,
        autoreload=False,
    )


def purge_expired_guests(db: Database) -> None:
    """Borra los invitados vencidos (y sus archivos) y deja constancia."""
    try:
        for username in db.purge_expired_guests(config.GUEST_SESSION_HOURS):
            db.record_action(None, "guest.expired", username)
    except Exception as exc:
        print(f"[mantenimiento] Error al purgar invitados: {exc}")


def purge_old_logs(db: Database) -> None:
    """Retención de bitácoras: borra lo anterior a LOG_RETENTION_DAYS."""
    try:
        removed = db.purge_logs(config.LOG_RETENTION_DAYS)
        if any(removed.values()):
            print(f"[mantenimiento] Bitácoras purgadas: {removed}")
    except Exception as exc:
        print(f"[mantenimiento] Error al purgar bitácoras: {exc}")


def start_server():
    # Chequeos previos al arranque: sin compilador o sin PostgreSQL no tiene
    # sentido abrir el puerto, así el error se ve claro en los logs.
    if not GCC_BIN:
        sys.exit("Error: No se encontró un compilador GCC compatible (gcc-14 o gcc).")
    if not config.DATABASE_URL:
        sys.exit("Error: falta DATABASE_URL (postgresql://usuario:clave@host:5432/base) en .env.")

    try:
        app = make_app()
    except Exception as exc:
        # Base inaccesible o con migraciones pendientes (el mensaje lo dice).
        sys.exit(f"Error al iniciar la base de datos: {exc}")

    # Resumen de configuración efectiva (sin secretos): sirve para diagnosticar
    # rápido un despliegue con sandbox, Turnstile o sesiones mal configurados.
    print(f"[IDE C23] Versión: {__version__}")
    print(f"[IDE C23] Compilador: {GCC_BIN}")
    print(f"[IDE C23] Librería pre-enlazada: {config.LIB_DIR}")
    print(f"[IDE C23] Máximo de archivos abiertos por usuario: {config.MAX_OPEN_FILES}")
    print(f"[IDE C23] Sandbox por UID: {'activo' if SANDBOX_ACTIVE else 'inactivo'}")
    print(f"[IDE C23] Captcha: {config.CAPTCHA_PROVIDER}")
    print(f"[IDE C23] Registro público: {'habilitado (requiere código)' if config.ALLOW_REGISTRATION else 'deshabilitado'}")
    print(f"[IDE C23] Sesión: máx. {config.SESSION_MAX_AGE_HOURS} h, inactividad {config.SESSION_IDLE_MINUTES} min")
    print(f"[IDE C23] Sesiones: {sessions.backend_name}")
    print(f"[IDE C23] Frontend: {config.STATIC_DIR if config.STATIC_DIR.is_dir() else 'servido por Nginx'}")
    if sessions.backend_name == "redis":
        # Si REDIS_URL está definido pero Redis no responde, es preferible
        # abortar: arrancar sin sesiones daría un servicio inutilizable.
        try:
            sessions.redis.ping()
        except Exception as exc:
            sys.exit(f"Error: no se pudo conectar a Redis ({exc}).")

    max_body = config.MAX_BODY_SIZE_MB * 1024 * 1024
    port = config.PORT
    # En desarrollo se prueba un rango corto de puertos si el elegido está
    # ocupado. En producción PORT_AUTO_INCREMENT=false para fallar explícito.
    last_port = port + (50 if config.PORT_AUTO_INCREMENT else 1)
    for candidate in range(port, last_port):
        try:
            app.listen(candidate, address=config.BIND_ADDRESS, max_body_size=max_body)
            port = candidate
            break
        except OSError as exc:
            # errno 98 = EADDRINUSE. Cualquier otro error se propaga.
            if exc.errno == 98 and candidate + 1 < last_port:
                continue
            raise

    # Hilos para tareas bloqueantes: uno menos que el pool de la base, así
    # nunca piden más conexiones de las que hay (ver DB_POOL_MAX).
    tornado.ioloop.IOLoop.current().asyncio_loop.set_default_executor(
        concurrent.futures.ThreadPoolExecutor(max_workers=config.API_THREADS, thread_name_prefix="api")
    )
    print(f"[IDE C23] Capacidad: {config.MAX_CONCURRENT_RUNS} programas vivos, "
          f"{capacity.compile_limit()} compilaciones simultáneas, pool de base {config.DB_POOL_MAX}, "
          f"{config.API_THREADS} hilos")
    print(f"[IDE C23] Filtro de red del sandbox: "
          f"{'activo' if NETWORK_FILTER_ON else 'INACTIVO'}")

    # Limpieza periódica de sesiones vencidas.
    # Con Redis el TTL lo hace el propio servidor y purge_expired es un no-op;
    # en memoria libera las sesiones que nadie volvió a consultar.
    tornado.ioloop.PeriodicCallback(sessions.purge_expired, 10 * 60 * 1000).start()

    # Mantenimiento de la base: invitados vencidos cada 10 minutos y
    # retención de bitácoras una vez por día (y una vez al arrancar).
    db = app.settings["db"]
    tornado.ioloop.PeriodicCallback(lambda: purge_expired_guests(db), 10 * 60 * 1000).start()
    tornado.ioloop.PeriodicCallback(lambda: purge_old_logs(db), 24 * 3600 * 1000).start()
    tornado.ioloop.IOLoop.current().add_callback(purge_old_logs, db)
    print(f"[IDE C23] Bitácoras: se conservan {config.LOG_RETENTION_DAYS} días")

    print("============================================================")
    print(f"  API del IDE Online C23 escuchando en el puerto {port}")
    print("============================================================")
    tornado.ioloop.IOLoop.current().start()


if __name__ == "__main__":
    start_server()

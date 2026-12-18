"""
Handler base: cabeceras de seguridad, autenticación y utilidades comunes.
"""

import json
from typing import Optional

import tornado.web
from tornado.ioloop import IOLoop

from backend import config
from backend.database.core import DatabaseBusy
from backend.security import normalize_user_path
from backend.sessions import sessions


def parse_int(value, default: Optional[int] = None) -> Optional[int]:
    """Convierte a int sin lanzar; default (None) si no es un entero válido.

    Se usa para ids que llegan del JSON o de la query string: un id inválido
    debe responder 400, no provocar un 500.
    """
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def get_client_ip(request) -> str:
    """IP del cliente. Solo usa cabeceras de proxy si TRUST_PROXY_HEADERS."""
    # Estas cabeceras las puede falsificar cualquiera que llegue directo a la
    # API, así que solo se confían cuando hay un proxy propio delante.
    if config.TRUST_PROXY_HEADERS:
        # X-Real-IP primero: lo fija el Nginx del frontend con la IP real.
        for header in ("X-Real-IP", "CF-Connecting-IP"):
            value = request.headers.get(header, "").strip()
            if value:
                return value[:64]
        # X-Forwarded-For puede traer una cadena "cliente, proxy1, proxy2":
        # la primera entrada es la IP original.
        forwarded = request.headers.get("X-Forwarded-For", "")
        if forwarded:
            return forwarded.split(",")[0].strip()[:64]
    # Sin proxy de confianza se usa la IP de la conexión TCP (no falsificable).
    return (request.remote_ip or "")[:64]


def apply_security_headers(handler) -> None:
    """Cabeceras HTTP de endurecimiento comunes a API y estáticos."""
    # nosniff: el navegador no adivina el tipo MIME (evita XSS por archivos
    # subidos o respuestas con tipo ambiguo).
    handler.set_header("X-Content-Type-Options", "nosniff")
    # DENY: la página no puede embeberse en un iframe (clickjacking).
    handler.set_header("X-Frame-Options", "DENY")
    # No filtrar la URL de origen a sitios externos.
    handler.set_header("Referrer-Policy", "same-origin")
    # La aplicación no necesita cámara, micrófono ni geolocalización.
    handler.set_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    # HSTS solo tiene sentido sobre HTTPS; se activa junto con COOKIE_SECURE.
    if config.COOKIE_SECURE:
        handler.set_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")


OVERLOADED_MESSAGE = ("El sistema está sobrecargado en este momento. "
                      "Esperá unos segundos y volvé a intentar.")


class BaseHandler(tornado.web.RequestHandler):
    def log_exception(self, typ, value, tb):
        # La sobrecarga no es un error del código: una línea, sin traza.
        if isinstance(value, DatabaseBusy):
            print(f"[sobrecarga] {self.request.method} {self.request.path}: pool de la base agotado")
            return
        super().log_exception(typ, value, tb)

    def set_default_headers(self):
        apply_security_headers(self)

    @property
    def db(self):
        return self.application.settings["db"]

    # ----------------------------------------------------------------
    # Respuestas
    # ----------------------------------------------------------------
    def write_error_json(self, status: int, message: str, **extra) -> None:
        """Respuesta de error uniforme: {"error": "...", ...datos extra}."""
        self.set_status(status)
        self.write({"error": message, **extra})

    def write_error(self, status_code, **kwargs):
        # Pool de la base agotado: 503 con overloaded=true para que el
        # frontend muestre el aviso de sistema sobrecargado.
        exc = kwargs.get("exc_info", (None, None, None))[1]
        if isinstance(exc, DatabaseBusy):
            self.set_status(503)
            self.set_header("Retry-After", "10")
            self.set_header("Content-Type", "application/json; charset=UTF-8")
            self.finish(json.dumps({"error": OVERLOADED_MESSAGE, "overloaded": True}))
            return
        # Nunca exponer trazas ni detalles internos al cliente.
        # Tornado llama a write_error ante excepciones no controladas; los
        # 5xx se reemplazan por un mensaje genérico y los 4xx conservan la
        # razón HTTP (por ejemplo "Forbidden").
        self.set_header("Content-Type", "application/json; charset=UTF-8")
        self.finish(json.dumps({"error": "Error interno del servidor." if status_code >= 500
                                else self._reason}))

    async def run_blocking(self, func, *args):
        """Ejecuta una función bloqueante (p. ej. hash de contraseñas) fuera
        del event loop para no frenar al resto de los usuarios."""
        # Tornado es single-thread: un PBKDF2 de 600k iteraciones o una
        # consulta lenta bloquearían todas las conexiones si corrieran aquí.
        # run_in_executor usa el ThreadPoolExecutor por defecto de asyncio.
        return await IOLoop.current().run_in_executor(None, func, *args)

    # ----------------------------------------------------------------
    # Autenticación
    # ----------------------------------------------------------------
    def get_request_token(self) -> Optional[str]:
        # Dos mecanismos equivalentes: Authorization: Bearer (clientes/API) y
        # la cookie firmada (navegador). El token en claro solo vive en la
        # sesión del servidor; aquí solo se extrae.
        auth_header = self.request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:].strip()
            if token:
                return token
        # max_age_days=2 valida la firma y la antigüedad de la cookie; la
        # expiración real la decide el almacén de sesiones.
        cookie = self.get_signed_cookie(config.SESSION_COOKIE_NAME, max_age_days=2)
        return cookie.decode("utf-8") if cookie else None

    def get_current_user(self) -> Optional[dict]:
        # Tornado usa current_user para el decorador @authenticated; aquí se
        # resuelve contra Redis o memoria en cada petición.
        return sessions.get_user(self.get_request_token())

    def set_session_cookie(self, token: str) -> None:
        # HttpOnly: JavaScript no puede leer la cookie (mitiga XSS de robo de
        # sesión). SameSite=Strict: no se envía en peticiones cross-site
        # (mitiga CSRF). Secure: solo por HTTPS (activar en producción).
        self.set_signed_cookie(
            config.SESSION_COOKIE_NAME,
            token,
            expires_days=None,
            httponly=True,
            secure=config.COOKIE_SECURE,
            samesite="Strict",
        )

    def clear_session_cookie(self) -> None:
        """Borra la cookie de sesión (logout)."""
        self.clear_cookie(config.SESSION_COOKIE_NAME)

    def require_roles(self, *roles) -> Optional[dict]:
        """Devuelve el usuario actual si tiene uno de los roles indicados.

        Si no está autenticado responde 401 y si no tiene permisos 403.
        Sin roles, solo exige una sesión válida.
        """
        user = self.current_user
        if not user:
            self.write_error_json(401, "No autenticado.")
            return None
        # Comparación contra una lista blanca de roles. Sin roles alcanza con
        # estar autenticado (require_user).
        if roles and user.get("role") not in roles:
            self.write_error_json(403, "No tenés permisos para realizar esta acción.")
            return None
        return user

    def require_user(self) -> Optional[dict]:
        return self.require_roles()

    # ----------------------------------------------------------------
    # Bitácora de acciones
    # ----------------------------------------------------------------
    def audit(self, action: str, target: str = "", details: Optional[dict] = None,
              actor: Optional[dict] = None) -> None:
        """Registra una acción en action_logs con la IP y el navegador de la
        petición. Un fallo al registrar nunca hace fallar la operación."""
        try:
            self.db.record_action(
                actor if actor is not None else self.current_user,
                action, target, details, self.get_client_ip(), self.get_user_agent(),
            )
        except Exception as exc:
            print(f"[bitácora] No se pudo registrar {action}: {exc}")

    # ----------------------------------------------------------------
    # Datos de la petición
    # ----------------------------------------------------------------
    def get_client_ip(self) -> str:
        return get_client_ip(self.request)

    def get_user_agent(self) -> str:
        return (self.request.headers.get("User-Agent", "") or "")[:512]

    def json_body(self) -> dict:
        # Un cuerpo vacío, JSON inválido o un array se tratan como {}: los
        # handlers validan los campos y responden 400, nunca 500 por parseo.
        try:
            data = json.loads(self.request.body.decode("utf-8"))
        except Exception:
            return {}
        return data if isinstance(data, dict) else {}

    def body_str(self, data: dict, key: str, default: str = "") -> str:
        """Lee un campo de texto del JSON tolerando tipos inválidos."""
        # Si llega un número, null o un objeto en lugar de un string, se usa
        # el default. Evita .strip() sobre tipos que no son texto.
        value = data.get(key, default)
        return value if isinstance(value, str) else default

    def valid_path_or_error(self, raw, message: str = "Ruta inválida.",
                            allow_empty: bool = False) -> Optional[str]:
        """Normaliza una ruta de usuario o responde 400 y devuelve None."""
        # Centraliza la validación de path traversal: todos los endpoints que
        # reciben rutas pasan por normalize_user_path.
        path = normalize_user_path(raw, allow_empty=allow_empty)
        if path is None:
            self.write_error_json(400, message)
        return path

    def check_xsrf_cookie(self):
        # La API usa tokens Bearer / cookie SameSite=Strict, no formularios.
        # Por eso se desactiva la comprobación XSRF de Tornado: no hay envíos
        # de formularios cross-site que proteger.
        return None

"""
Gateway de apps: ``/api/apps/<app>/<ruta>`` → backend propio de la app.

La API de asado decide el acceso (sesión, app habilitada, límite de
peticiones y cupo de invitados) y reenvía la petición al backend de la app,
que escucha solo en la red interna, con la identidad firmada (contrato en
``backend/platform/gateway.py`` y docs/GATEWAY_APPS.md). Del cliente solo
pasan el cuerpo y unas pocas cabeceras; de la respuesta, el estado, el cuerpo
y unas pocas cabeceras.
"""

import functools
import re
import secrets
from typing import Dict, Optional

from tornado.httpclient import HTTPClientError, HTTPRequest
from tornado.ioloop import IOLoop
from tornado.simple_httpclient import HTTPTimeoutError, SimpleAsyncHTTPClient

from backend import config, ratelimit
from backend.platform import app_activity, gateway
from backend.platform.apps import APPS, guest_max_uses
from backend.platform.handlers.base import BaseHandler

# Cabeceras del cliente que llegan al backend (nunca Cookie ni Authorization:
# la identidad la pone el gateway).
FORWARD_REQUEST_HEADERS = ("Content-Type", "Accept", "Accept-Language")
# Cabeceras del backend que llegan al cliente (nunca Set-Cookie).
FORWARD_RESPONSE_HEADERS = ("Content-Type", "Content-Disposition", "Cache-Control", "ETag",
                            "Last-Modified")
METHODS_WITH_BODY = ("POST", "PUT", "PATCH")
# Ruta del backend: segmentos simples, sin "." ni ".." ni barras dobles.
SUBPATH_RE = re.compile(r"^(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*)(?:/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*/?$")

APP_DISABLED_MESSAGE = "No tenés habilitada esta aplicación."
UNAVAILABLE_MESSAGE = "La aplicación no está disponible en este momento. Probá de nuevo en unos minutos."

# Un cliente HTTP por bucle de eventos (la API y las pruebas pueden correr
# en bucles distintos), con tope de tamaño de respuesta.
_clients: Dict[int, SimpleAsyncHTTPClient] = {}


def http_client() -> SimpleAsyncHTTPClient:
    loop = IOLoop.current()
    client = _clients.get(id(loop))
    if client is None:
        client = _clients[id(loop)] = SimpleAsyncHTTPClient(
            force_instance=True,
            max_clients=64,
            max_body_size=config.APP_GATEWAY_MAX_RESPONSE_MB * 1024 * 1024,
        )
    return client


def consumes_guest_use(app: Dict, method: str, path: str) -> bool:
    """¿La petición consume cupo del invitado? (rutas del catálogo)."""
    return any(method == m and re.fullmatch(pattern, path)
               for m, pattern in app.get("guest_usage_routes", ()))


def new_request_id() -> str:
    return secrets.token_hex(8)


async def fetch_signed(app: Dict, method: str, path: str, body: bytes = b"",
                       user: Optional[Dict] = None, request_id: str = "",
                       headers: Optional[Dict[str, str]] = None, timeout: Optional[float] = None):
    """Pide ``path`` al backend de la app con la identidad firmada. Devuelve
    la respuesta (también las de error HTTP); lanza si no hubo respuesta."""
    signed = gateway.signed_headers(config.APP_GATEWAY_SECRET, method, path, body, user,
                                    request_id or new_request_id())
    request = HTTPRequest(
        app["backend_url"].rstrip("/") + path,
        method=method,
        headers={**(headers or {}), **signed},
        body=body if method in METHODS_WITH_BODY else (body or None),
        allow_nonstandard_methods=True,
        follow_redirects=False,
        connect_timeout=min(5, timeout or config.APP_GATEWAY_TIMEOUT_SECONDS),
        request_timeout=timeout or config.APP_GATEWAY_TIMEOUT_SECONDS,
        decompress_response=False,
    )
    try:
        return await http_client().fetch(request, raise_error=True)
    except HTTPClientError as exc:
        # 599 es "sin respuesta" (tiempo excedido, conexión cortada).
        if exc.response is None or exc.code == 599:
            raise
        return exc.response


class AppGatewayHandler(BaseHandler):
    async def _proxy(self, app_id: str, subpath: str):
        app = APPS.get(app_id)
        if not app or not app.get("backend_url"):
            self.write_error_json(404, "La aplicación no existe.")
            return
        if not config.APP_GATEWAY_SECRET:
            self.write_error_json(503, UNAVAILABLE_MESSAGE)
            return

        user = self.require_user()
        if not user:
            return
        if not await self.run_blocking(self.db.user_has_app, user, app_id):
            self.write_error_json(403, APP_DISABLED_MESSAGE, app_disabled=True)
            return
        if not SUBPATH_RE.match(subpath):
            self.write_error_json(400, "Ruta inválida.")
            return

        # Límite de peticiones por usuario y por app (ventana de un minuto).
        if ratelimit.add_failure(f"gw:{app_id}:{user['id']}", 60) > config.APP_GATEWAY_RATE_PER_MINUTE:
            self.set_header("Retry-After", "60")
            self.write_error_json(429, "Demasiadas peticiones seguidas. Esperá un minuto.")
            return

        method = self.request.method
        path = "/" + subpath + (f"?{self.request.query}" if self.request.query else "")

        # Cupo del invitado: se reserva antes de reenviar (así dos pestañas a
        # la vez no lo superan) y se devuelve si el backend no respondió.
        reserved = None
        max_uses = guest_max_uses(app_id)
        if (user.get("role") == "guest" and max_uses is not None
                and consumes_guest_use(app, method, "/" + subpath.rstrip("/"))):
            reserved = (app_id, user.get("guest_code") or "", user.get("device_id") or "")
            if not await self.run_blocking(self.db.reserve_guest_use, *reserved, max_uses):
                label = app.get("guest_usage_label", "usos")
                self.write_error_json(
                    403, f"Alcanzaste el límite de {max_uses} {label} como invitado. "
                         "Creá una cuenta para seguir sin límites.",
                    guest_limit=True)
                return

        request_id = new_request_id()
        self.set_header("X-Request-Id", request_id)
        headers = {h: self.request.headers[h] for h in FORWARD_REQUEST_HEADERS if h in self.request.headers}
        try:
            response = await fetch_signed(app, method, path, self.request.body or b"", user,
                                          request_id, headers)
        except Exception as exc:
            if reserved:
                await self.run_blocking(self.db.refund_guest_use, *reserved)
            print(f"[gateway] {app_id} {method} {path} ({request_id}): {exc}")
            if isinstance(exc, HTTPTimeoutError):
                self.write_error_json(504, "La aplicación tardó demasiado en responder.")
            else:
                self.write_error_json(502, UNAVAILABLE_MESSAGE)
            return

        await self._record_activity(app_id, user, method, "/" + subpath.rstrip("/"), response)

        self.set_status(response.code, response.reason)
        # Sin tipo declarado no se deja que el navegador lo trate como HTML.
        self.set_header("Content-Type", "application/octet-stream")
        for name in FORWARD_RESPONSE_HEADERS:
            value = response.headers.get(name)
            if value:
                self.set_header(name, value)
        # Lo que devuelve una app es una API, no páginas: aunque una respuesta
        # trajera HTML, no ejecuta nada en el origen de asado.
        self.set_header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; sandbox")
        if response.code != 304 and response.body:
            self.write(response.body)

    async def _record_activity(self, app_id: str, user: Dict, method: str, path: str, response):
        """Registra la petición si la app la marca en activity_routes. Un
        fallo del registro no afecta la respuesta."""
        try:
            entry = app_activity.activity_entry(app_id, method, path, self.request.body or b"",
                                                response.code, response.body)
            if not entry:
                return
            device = (user.get("device_id") if user.get("role") == "guest" else "") or \
                app_activity.device_from_header(self.request.headers.get("X-Device-Id", ""))
            await self.run_blocking(functools.partial(
                self.db.record_app_activity, app_id, user=user, ip=self.get_client_ip(),
                device_id=device, **entry))
        except Exception as exc:  # noqa: BLE001 - el registro nunca corta la respuesta
            print(f"[gateway] no se pudo registrar la actividad de {app_id}: {exc}")

    async def get(self, app_id, subpath):
        await self._proxy(app_id, subpath)

    async def post(self, app_id, subpath):
        await self._proxy(app_id, subpath)

    async def put(self, app_id, subpath):
        await self._proxy(app_id, subpath)

    async def patch(self, app_id, subpath):
        await self._proxy(app_id, subpath)

    async def delete(self, app_id, subpath):
        await self._proxy(app_id, subpath)

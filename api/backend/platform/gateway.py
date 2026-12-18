"""
Contrato del gateway de apps, versión 1 (docs/GATEWAY_APPS.md).

La API de asado reenvía ``/api/apps/<app>/<ruta>`` al backend propio de la
app (``/<ruta>``) y le agrega la identidad de quien pide, firmada con HMAC-
SHA256 y el secreto compartido ``APP_GATEWAY_SECRET``. El backend de la app
verifica la firma y no confía en nada más: nunca lee la base de asado ni las
cookies de la plataforma.

Este módulo es la implementación de referencia: ``signed_headers`` la usa el
gateway y ``verify`` sirve de modelo (y de prueba) para los backends.
"""

import hashlib
import hmac
import time
from typing import Dict, Mapping, Optional

CONTRACT = "1"

H_CONTRACT = "X-Asado-Contract"
H_REQUEST_ID = "X-Asado-Request-Id"
H_TIMESTAMP = "X-Asado-Timestamp"
H_USER_ID = "X-Asado-User-Id"
H_USER = "X-Asado-User"
H_ROLE = "X-Asado-Role"
H_GUEST = "X-Asado-Guest"
H_SIGNATURE = "X-Asado-Signature"

# Diferencia máxima de reloj (segundos) que acepta un backend: una petición
# firmada no se puede reutilizar más tarde.
MAX_SKEW_SECONDS = 60


def canonical(method: str, path: str, timestamp: str, request_id: str, user_id: str,
              username: str, role: str, guest: str, body: bytes) -> bytes:
    """Texto que se firma: una línea por campo, en este orden. ``path`` es la
    ruta tal como la recibe el backend (sin el prefijo /api/apps/<app>), con
    la query string si la hay."""
    return "\n".join([
        CONTRACT, method.upper(), path, timestamp, request_id,
        user_id, username, role, guest,
        hashlib.sha256(body or b"").hexdigest(),
    ]).encode("utf-8")


def _signature(secret: str, message: bytes) -> str:
    return "v1=" + hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()


def signed_headers(secret: str, method: str, path: str, body: bytes, user: Optional[Dict],
                   request_id: str, now: Optional[float] = None) -> Dict[str, str]:
    """Cabeceras de identidad para el backend. Sin usuario (por ejemplo, la
    consulta de /health del estado del sistema) el rol es ``system``."""
    user = user or {}
    fields = {
        H_CONTRACT: CONTRACT,
        H_REQUEST_ID: request_id,
        H_TIMESTAMP: str(int(now if now is not None else time.time())),
        H_USER_ID: str(user.get("id") or ""),
        H_USER: str(user.get("username") or ""),
        H_ROLE: str(user.get("role") or "system"),
        H_GUEST: "1" if user.get("role") == "guest" else "0",
    }
    fields[H_SIGNATURE] = _signature(secret, canonical(
        method, path, fields[H_TIMESTAMP], fields[H_REQUEST_ID], fields[H_USER_ID],
        fields[H_USER], fields[H_ROLE], fields[H_GUEST], body))
    return fields


def verify(secret: str, method: str, path: str, headers: Mapping[str, str], body: bytes,
           now: Optional[float] = None) -> bool:
    """Lo que hace un backend de app con cada petición: rechaza todo lo que no
    venga firmado por el gateway, con otro contrato o fuera de tiempo."""
    if not secret:
        return False
    get = headers.get
    if get(H_CONTRACT) != CONTRACT:
        return False
    timestamp = get(H_TIMESTAMP) or ""
    try:
        skew = abs((now if now is not None else time.time()) - int(timestamp))
    except ValueError:
        return False
    if skew > MAX_SKEW_SECONDS:
        return False
    expected = _signature(secret, canonical(
        method, path, timestamp, get(H_REQUEST_ID) or "", get(H_USER_ID) or "",
        get(H_USER) or "", get(H_ROLE) or "", get(H_GUEST) or "", body))
    return hmac.compare_digest(expected, get(H_SIGNATURE) or "")

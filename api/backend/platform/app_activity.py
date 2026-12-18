"""
Paneles de administración de las apps y registro de su actividad.

Nivel de acceso al panel de una app con ``app_admins`` en el catálogo:

- ``"admin"``: administradores de asado y administradores de la app
  (tabla ``app_admins``). Ven todo: actividad de usuarios e invitados,
  usuarios con la app, códigos de acceso.
- ``"teacher"``: docentes con algún estudiante de sus cursos activos que
  tiene la app habilitada. Ven solo a esos estudiantes y su actividad.

Registro: el gateway llama a ``activity_entry`` con cada respuesta. Las
rutas que se registran y su acción salen de ``activity_routes`` del
catálogo; de la respuesta se toma la cantidad de filas, nunca las filas.
"""

import json
import re
from typing import Dict, List, Optional

from backend.platform.apps import APPS

# Identificador de dispositivo que manda el navegador (X-Device-Id). Lo
# informa el cliente: en el panel es un dato orientativo.
DEVICE_ID_RE = re.compile(r"^[A-Za-z0-9_.-]{1,128}$")


def panel_apps() -> List[str]:
    """Apps con panel propio para sus administradores y docentes."""
    return [app_id for app_id, app in APPS.items() if app.get("app_admins")]


def admin_level(db, user: Optional[Dict], app_id: str) -> Optional[str]:
    """``"admin"``, ``"teacher"`` o None (sin acceso al panel)."""
    if not user or app_id not in panel_apps():
        return None
    role = user.get("role")
    if role == "admin":
        return "admin"
    if role in ("guest", None):
        return None
    if db.is_app_admin(user["id"], app_id):
        return "admin"
    if role == "teacher" and db.teacher_has_app_students(user["id"], app_id):
        return "teacher"
    return None


def visible_panels(db, user: Optional[Dict]) -> List[str]:
    """Paneles de apps que ve la cuenta (para el catálogo)."""
    return [app_id for app_id in panel_apps() if admin_level(db, user, app_id)]


def _route_action(app: Dict, method: str, path: str):
    for route_method, pattern, action in app.get("activity_routes", ()):
        match = re.fullmatch(pattern, path)
        if method == route_method and match:
            return action, match.groupdict()
    return None


def _json(body: Optional[bytes]) -> Dict:
    try:
        data = json.loads(body or b"null")
    except (ValueError, UnicodeDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def _int(value) -> Optional[int]:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def device_from_header(value: str) -> str:
    value = (value or "").strip()
    return value if DEVICE_ID_RE.match(value) else ""


def activity_entry(app_id: str, method: str, path: str, request_body: bytes,
                   status_code: int, response_body: Optional[bytes]) -> Optional[Dict]:
    """Datos a registrar de una respuesta del backend, o None si la ruta no
    se registra. ``path`` sin la query."""
    app = APPS.get(app_id) or {}
    found = _route_action(app, method, path)
    if not found:
        return None
    action, groups = found
    request = _json(request_body)
    response = _json(response_body)
    sql = request.get("query")
    correct = response.get("correcto")
    error = response.get("error")
    return {
        "action": action,
        "input_text": sql if isinstance(sql, str) else "",
        "guide": groups.get("guide"),
        "exercise": groups.get("exercise"),
        "status_code": status_code,
        "success": 200 <= status_code < 300,
        "correct": correct if isinstance(correct, bool) else None,
        "row_count": _int(response.get("rowCount")),
        "duration_ms": _int(response.get("durationMs")),
        "error": error if isinstance(error, str) else None,
    }


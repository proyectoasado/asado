"""
Catálogo de apps de la plataforma asado.

Las apps se definen acá (código) y su habilitación por usuario se guarda en
``user_apps``. Las de ``platform_feature=True`` (Soporte) son, para la persona
usuaria, una función general de la plataforma: no se ofrecen como app en la
página de inicio pública, el selector de apps las muestra junto a "Inicio" y
toda cuenta nueva las recibe.

Ninguna otra app nace habilitada: se
habilita con un código de acceso de la app o desde la administración (también
al crear la cuenta). Los invitados entran directo a las apps con
``guest=True`` (por ahora, el IDE) sin cuenta de la plataforma, con los
límites de D13. Los administradores acceden a todas.

Campos de cada app:

- ``guest_max_uses`` y ``guest_usage_label``: cupo de un invitado por código y
  dispositivo (en el IDE, ejecuciones; en Pampero SQL, consultas). El cupo es
  el nombre de un ajuste de ``config`` (se lee en cada uso) o un número.
- Apps con backend propio, detrás del gateway (docs/GATEWAY_APPS.md):
  ``backend_url`` (URL interna; vacía, la app no está desplegada) y
  ``guest_usage_routes`` (pares método y expresión regular de la ruta del
  backend que consumen el cupo del invitado). Son internos: no se publican.
- ``version`` y ``upstream``: versión propia e informativa de la app y, si
  deriva de otro proyecto, de qué commit (D11).
"""

from typing import Dict, Iterable, List, Optional

from backend import config

APPS: Dict[str, Dict] = {
    "ide": {
        "id": "ide",
        "name": "IDE Online C23",
        "path": "/ide-c23",
        "admin_path": "/ide-c23/admin",
        "description": "Escribí, compilá y ejecutá programas en C23 desde el navegador.",
        "guest": True,
        "platform_feature": False,
        "guest_max_uses": "GUEST_MAX_EXECUTIONS",
        "guest_usage_label": "ejecuciones",
    },
    "pampero-sql": {
        "id": "pampero-sql",
        "name": "Pampero SQL",
        "path": "/pampero-sql",
        # Panel propio: lo ven los admins de asado, los admins de la app
        # (app_admins) y los docentes con estudiantes que la tienen.
        "admin_path": "/pampero-sql/admin",
        "app_admins": True,
        "description": "Laboratorio de consultas SQL: ejecutá consultas sobre la base Pampero desde el navegador.",
        "guest": True,
        "platform_feature": False,
        "guest_max_uses": "PAMPERO_SQL_GUEST_MAX_QUERIES",
        "guest_usage_label": "consultas",
        # Debe coincidir con apps/pampero-sql/asado/version.json.
        "version": "0.1.0",
        "upstream": "websql@22c4ae1",
        "backend_url": config.PAMPERO_SQL_API_URL,
        "guest_usage_routes": [
            ("POST", r"/api/query"),
            ("POST", r"/api/exercises/[^/]+/[^/]+/check"),
        ],
        # Lo que registra el gateway en app_activity_logs (ver
        # backend/platform/app_activity.py): acción por ruta.
        "activity_routes": [
            ("POST", r"/api/query", "query"),
            ("POST", r"/api/exercises/(?P<guide>[^/]+)/(?P<exercise>[^/]+)/check", "check"),
        ],
    },
    "visualizador-ae": {
        "id": "visualizador-ae",
        "name": "Visualizador Algoritmos y Estructuras",
        "path": "/visualizador-ae",
        "description": "Visualizá y animá estructuras de datos y algoritmos paso a paso desde el navegador.",
        "guest": True,
        "platform_feature": False,
        "guest_max_uses": "VISUALIZADOR_AE_GUEST_MAX_SAVES",
        "guest_usage_label": "guardados",
        # Debe coincidir con apps/visualizador-ae/version.json.
        "version": "0.1.0",
        "backend_url": config.VISUALIZADOR_AE_API_URL,
        "guest_usage_routes": [
            ("POST", r"/api/workspaces"),
            ("PUT", r"/api/workspaces/\d+"),
        ],
    },
    "soporte": {
        "id": "soporte",
        "name": "Soporte",
        "path": "/soporte",
        "admin_path": "/admin?seccion=support",
        "description": "Tus consultas al equipo de asado y sus respuestas.",
        "guest": False,
        "platform_feature": True,
    },
}

# Una app con backend propio sin desplegar (sin URL) no forma parte de asado.
for _app_id in [a for a, app in APPS.items() if "backend_url" in app and not app["backend_url"]]:
    del APPS[_app_id]

# Las funciones de la plataforma (Soporte): las recibe toda cuenta nueva.
PLATFORM_FEATURES: List[str] = [app_id for app_id, app in APPS.items() if app.get("platform_feature")]
# Las apps que se habilitan por cuenta (código de acceso o administración).
ACCOUNT_APPS: List[str] = [app_id for app_id, app in APPS.items() if not app.get("platform_feature")]


# Datos internos del catálogo: nunca salen en /api/apps.
PRIVATE_KEYS = {"backend_url", "guest_usage_routes", "guest_max_uses", "activity_routes"}


def public_catalog(enabled: List[str], is_admin: bool = False,
                   admin_apps: Iterable[str] = ()) -> List[Dict]:
    """Apps para el lanzador, con la marca de habilitada para el usuario.
    ``admin_apps``: apps cuyo panel ve sin ser admin de asado (admin de la
    app o docente con estudiantes que la usan)."""
    admin_apps = set(admin_apps)
    return [
        {**{k: v for k, v in app.items()
            if k not in PRIVATE_KEYS and (k != "admin_path" or is_admin or app_id in admin_apps)},
         "enabled": is_admin or app_id in enabled}
        for app_id, app in APPS.items()
    ]


def backend_apps() -> List[Dict]:
    """Apps con backend propio desplegado (con URL interna)."""
    return [app for app in APPS.values() if app.get("backend_url")]


def guest_max_uses(app_id: str) -> Optional[int]:
    """Cupo de un invitado en la app (None: sin cupo)."""
    value = (APPS.get(app_id) or {}).get("guest_max_uses")
    if isinstance(value, str):
        return getattr(config, value)
    return value

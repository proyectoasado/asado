"""
Plataforma asado: apps habilitadas por usuario y ajustes del panel.
"""

import json
from typing import Any, Dict, List, Optional

from backend.platform.apps import ACCOUNT_APPS, APPS, PLATFORM_FEATURES


class PlatformMixin:
    # ----------------------------------------------------------------
    # Apps por usuario
    # ----------------------------------------------------------------
    @staticmethod
    def _enable_initial_apps(cur, user_id: int, apps=()) -> None:
        """Se llama dentro de la transacción del alta de cada cuenta.

        Toda cuenta recibe las funciones de la plataforma (Soporte). Ninguna
        app nace habilitada: solo las que elige el administrador al crear la
        cuenta (``apps``); el resto se habilita después con un código de
        acceso o desde la administración.
        """
        for app in PLATFORM_FEATURES + [a for a in apps if a in ACCOUNT_APPS]:
            cur.execute(
                "INSERT INTO user_apps (user_id, app) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (user_id, app),
            )

    def list_user_apps(self, user_id: int) -> List[str]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT app FROM user_apps WHERE user_id = %s AND enabled ORDER BY app",
                        (user_id,))
            return [r[0] for r in cur.fetchall()]

    def apps_for_users(self, user_ids: List[int]) -> Dict[int, List[str]]:
        if not user_ids:
            return {}
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT user_id, app FROM user_apps WHERE user_id = ANY(%s) AND enabled",
                        (list(user_ids),))
            result: Dict[int, List[str]] = {}
            for user_id, app in cur.fetchall():
                result.setdefault(user_id, []).append(app)
            return result

    def user_has_app(self, user: Optional[Dict], app: str) -> bool:
        """Invitados: solo la app de su código de invitado. Admins: todas."""
        if not user or app not in APPS:
            return False
        if user.get("role") == "guest":
            return bool(APPS[app]["guest"]) and app == user.get("guest_app", "ide")
        if user.get("role") == "admin":
            return True
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT 1 FROM user_apps WHERE user_id = %s AND app = %s AND enabled",
                        (user["id"], app))
            return cur.fetchone() is not None

    def set_user_app(self, user_id: int, app: str, enabled: bool) -> None:
        with self.connection() as conn:
            conn.cursor().execute(
                "INSERT INTO user_apps (user_id, app, enabled) VALUES (%s, %s, %s) "
                "ON CONFLICT (user_id, app) DO UPDATE SET enabled = EXCLUDED.enabled, "
                "updated_at = LOCALTIMESTAMP",
                (user_id, app, enabled),
            )

    # ----------------------------------------------------------------
    # Cupo de invitados en las apps del gateway
    # ----------------------------------------------------------------
    def reserve_guest_use(self, app: str, guest_code: str, device_id: str, max_uses: int) -> bool:
        """Suma un uso si todavía queda cupo (atómico: dos pestañas a la vez
        no lo superan). Devuelve False si ya se agotó."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "INSERT INTO app_guest_usage (app, guest_code, device_id, uses) "
                "SELECT %s, %s, %s, 1 WHERE %s >= 1 "
                "ON CONFLICT (app, guest_code, device_id) DO UPDATE "
                "SET uses = app_guest_usage.uses + 1, updated_at = LOCALTIMESTAMP "
                "WHERE app_guest_usage.uses < %s RETURNING uses",
                (app, guest_code, device_id, max_uses, max_uses),
            )
            return cur.fetchone() is not None

    def refund_guest_use(self, app: str, guest_code: str, device_id: str) -> None:
        """Devuelve un uso reservado cuando el backend de la app no respondió."""
        with self.connection() as conn:
            conn.cursor().execute(
                "UPDATE app_guest_usage SET uses = uses - 1 "
                "WHERE app = %s AND guest_code = %s AND device_id = %s AND uses > 0",
                (app, guest_code, device_id),
            )

    def app_guest_uses(self, app: str, guest_code: str, device_id: str) -> int:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT uses FROM app_guest_usage "
                        "WHERE app = %s AND guest_code = %s AND device_id = %s",
                        (app, guest_code, device_id))
            row = cur.fetchone()
            return row[0] if row else 0

    def guest_uses(self, app: str, guest_code: str, device_id: str) -> int:
        """Cupo usado por un código en un dispositivo, en cualquier app: el
        IDE cuenta sus ejecuciones; las apps del gateway, app_guest_usage."""
        if app == "ide":
            return self.count_guest_executions(guest_code, device_id)
        return self.app_guest_uses(app, guest_code, device_id)

    # ----------------------------------------------------------------
    # Ajustes
    # ----------------------------------------------------------------
    def get_setting(self, key: str, default: Any = None) -> Any:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT value FROM platform_settings WHERE key = %s", (key,))
            row = cur.fetchone()
        return row[0] if row else default

    def set_setting(self, key: str, value: Any, actor: Optional[Dict] = None) -> None:
        with self.connection() as conn:
            conn.cursor().execute(
                "INSERT INTO platform_settings (key, value, updated_by) VALUES (%s, %s, %s) "
                "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "
                "updated_at = LOCALTIMESTAMP, updated_by = EXCLUDED.updated_by",
                (key, json.dumps(value), (actor or {}).get("username")),
            )

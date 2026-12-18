"""
Panel de administración de una app (``/api/app-admin/<app>/...``), por
ahora el de Pampero SQL (``/pampero-sql/admin``).

Entran los administradores de asado, los administradores de la app y los
docentes con estudiantes que la tienen habilitada (niveles en
``backend/platform/app_activity.py``):

- nivel ``admin``: actividad de usuarios e invitados, usuarios con la app
  (quitar el acceso, restablecer la contraseña de estudiantes y docentes) y
  códigos de acceso de la app;
- nivel ``teacher``: solo los estudiantes de sus cursos activos con la app,
  su actividad y restablecer su contraseña.

Los códigos de acceso son los mismos de "Acceso a aplicaciones" de la
administración de asado, limitados a esta app.
"""

from typing import Optional

from backend.database.registration_codes import registration_code_error
from backend.platform.app_activity import admin_level
from backend.platform.apps import APPS
from backend.platform.handlers.admin import CodeLimitsMixin
from backend.platform.handlers.base import BaseHandler, parse_int
from backend.security import validate_password_strength
from backend.sessions import sessions

ROLE_FILTERS = {"", "student", "teacher", "admin"}
RESULT_FILTERS = {"", "ok", "error", "correct", "incorrect"}


class AppAdminBaseHandler(CodeLimitsMixin, BaseHandler):
    app_id: str = ""
    level: Optional[str] = None

    def prepare(self):
        self.app_id = self.path_args[0] if self.path_args else ""
        if self.app_id not in APPS or not APPS[self.app_id].get("app_admins"):
            self.write_error_json(404, "La aplicación no tiene panel de administración.")
            self.finish()
            return
        user = self.require_user()
        if not user:
            self.finish()
            return
        self.level = admin_level(self.db, user, self.app_id)
        if not self.level:
            self.write_error_json(403, "No tenés acceso a la administración de esta aplicación.")
            self.finish()

    def require_admin_level(self) -> bool:
        if self.level != "admin":
            self.write_error_json(403, "Solo la administración de la aplicación puede hacer esto.")
            return False
        return True

    @property
    def teacher_id(self) -> Optional[int]:
        """Para los docentes, el alcance de sus cursos; None para admins."""
        return self.current_user["id"] if self.level == "teacher" else None

    def common_args(self) -> dict:
        return {
            "q": self.get_argument("q", ""),
            "page": self.get_argument("page", "1"),
            "page_size": self.get_argument("page_size", "25"),
        }

    def in_teacher_scope(self, user_id: Optional[int]) -> bool:
        """¿El estudiante es de un curso activo del docente y tiene la app?"""
        return bool(
            user_id
            and self.db.teacher_course_for_student(self.current_user["id"], user_id)
            and self.db.user_has_app_enabled(user_id, self.app_id)
        )


class AppAdminMeHandler(AppAdminBaseHandler):
    """Nivel de acceso de quien entra al panel."""

    def get(self, _app):
        app = APPS[self.app_id]
        self.write({"status": "ok", "level": self.level,
                    "app": {"id": self.app_id, "name": app["name"], "path": app["path"]}})


class AppAdminActivityHandler(AppAdminBaseHandler):
    """Actividad de la app. scope=users (por defecto) o guests (solo admin).

    Filtros: q, role, action, result (ok, error, correct, incorrect),
    from, to, user_id.
    """

    def get(self, _app):
        scope = self.get_argument("scope", "users")
        if scope not in ("users", "guests"):
            self.write_error_json(400, "Registro inválido.")
            return
        if scope == "guests" and not self.require_admin_level():
            return
        role = self.get_argument("role", "").strip().lower()
        result = self.get_argument("result", "").strip().lower()
        action = self.get_argument("action", "").strip().lower()
        actions = {a for _m, _p, a in APPS[self.app_id].get("activity_routes", ())}
        if role not in ROLE_FILTERS or result not in RESULT_FILTERS or (action and action not in actions):
            self.write_error_json(400, "Filtro inválido.")
            return
        user_id = parse_int(self.get_argument("user_id", "")) if self.get_argument("user_id", "") else None
        data = self.db.list_app_activity(
            self.app_id, scope=scope, role=role, action=action, result=result,
            date_from=self.get_argument("from", ""), date_to=self.get_argument("to", ""),
            teacher_id=self.teacher_id, user_id=user_id, **self.common_args(),
        )
        self.write({"status": "ok", **data})


class AppAdminActivityDetailHandler(AppAdminBaseHandler):
    """Una entrada completa (con el SQL y el error)."""

    def get(self, _app, log_id):
        item = self.db.get_app_activity(self.app_id, int(log_id))
        visible = item and (self.level == "admin"
                            or (item["role"] == "student" and self.in_teacher_scope(item["user_id"])))
        if not visible:
            self.write_error_json(404, "Registro no encontrado.")
            return
        self.write({"status": "ok", "item": item})


class AppAdminUsersHandler(AppAdminBaseHandler):
    """Cuentas con la app habilitada (para docentes, sus estudiantes)."""

    def get(self, _app):
        role = self.get_argument("role", "").strip().lower()
        if role not in ROLE_FILTERS:
            self.write_error_json(400, "Rol inválido.")
            return
        data = self.db.list_app_users(self.app_id, role=role, teacher_id=self.teacher_id,
                                      **self.common_args())
        self.write({"status": "ok", **data})


class AppAdminUserAccessHandler(AppAdminBaseHandler):
    """Quita la app a una cuenta (solo nivel admin)."""

    def delete(self, _app, user_id):
        if not self.require_admin_level():
            return
        target = self.db.get_user_by_id(int(user_id))
        if not target or target["role"] == "guest" or not self.db.user_has_app_enabled(target["id"], self.app_id):
            self.write_error_json(404, "La cuenta no tiene habilitada esta aplicación.")
            return
        self.db.set_user_app(target["id"], self.app_id, False)
        self.audit("app_admin.remove_access", target["username"], {"app": self.app_id})
        self.write({"status": "ok", "message": f"Se quitó {APPS[self.app_id]['name']} a {target['username']}."})


class AppAdminUserPasswordHandler(AppAdminBaseHandler):
    """Restablece la contraseña de una cuenta con la app.

    - nivel admin: estudiantes y docentes con la app (nunca administradores);
    - nivel teacher: estudiantes de sus cursos activos con la app.

    Queda en la auditoría de contraseñas y se cierran las sesiones de la
    cuenta, como cuando lo hace un docente desde "Mis cursos".
    """

    async def post(self, _app, user_id):
        target = await self.run_blocking(self.db.get_user_by_id, int(user_id))
        course = None
        if not target or not await self.run_blocking(self.db.user_has_app_enabled, target["id"], self.app_id):
            allowed = False
        elif self.level == "admin":
            allowed = target["role"] in ("student", "teacher") and target["id"] != self.current_user["id"]
        else:
            course = await self.run_blocking(self.db.teacher_course_for_student,
                                             self.current_user["id"], target["id"])
            allowed = bool(course)
        if not allowed:
            self.write_error_json(403, "No podés restablecer la contraseña de esa cuenta.")
            return

        new_password = self.body_str(self.json_body(), "new_password")
        error = validate_password_strength(new_password, target["username"], target["email"])
        if error:
            self.write_error_json(400, error)
            return
        if not await self.run_blocking(self.db.set_user_password, target["id"], new_password):
            self.write_error_json(500, "No se pudo actualizar la contraseña.")
            return
        sessions.invalidate_user(target["id"])
        actor_role = ("admin" if self.current_user["role"] == "admin"
                      else "app_admin" if self.level == "admin" else "teacher")
        await self.run_blocking(
            self.db.record_password_reset, target, self.current_user, actor_role,
            course["id"] if course else None, self.get_client_ip(), self.get_user_agent(),
        )
        self.audit("app_admin.reset_password", target["username"],
                   {"app": self.app_id, "user_id": target["id"]})
        self.write({"status": "ok",
                    "message": f"Contraseña de {target['username']} actualizada. Se cerraron sus sesiones abiertas."})


class AppAdminCodesHandler(AppAdminBaseHandler):
    """Códigos de acceso a la app (solo nivel admin). Son los de "Acceso a
    aplicaciones" de asado, limitados a esta app."""

    def prepare(self):
        super().prepare()
        if not self._finished and not self.require_admin_level():
            self.finish()

    def get(self, _app):
        self.write({"status": "ok", "codes": self.db.list_app_access_codes(self.app_id)})

    def post(self, _app):
        data = self.json_body()
        code = self.body_str(data, "code").strip()
        code_error = registration_code_error(code)
        if code_error:
            self.write_error_json(400, code_error)
            return
        limits = self.code_limits(data)
        if limits is None:
            return
        max_uses, expires = limits
        description = self.body_str(data, "description").strip()
        if not self.db.create_app_access_code(self.app_id, code, description, expires, max_uses,
                                              self.current_user.get("username")):
            self.write_error_json(409, f"El código '{code.upper()}' ya existe.")
            return
        self.audit("app_code.create", code.upper(),
                   {"app": self.app_id, "max_uses": max_uses, "expires_at": expires})
        self.write({"status": "ok", "message": "Código de acceso creado."})

    def patch(self, _app):
        data = self.json_body()
        code_id = parse_int(data.get("id"))
        if not code_id or not isinstance(data.get("active"), bool):
            self.write_error_json(400, "Se requiere el código y el estado (active).")
            return
        # Solo los códigos de esta app.
        if not any(c["id"] == code_id for c in self.db.list_app_access_codes(self.app_id)):
            self.write_error_json(404, "No existe ese código.")
            return
        changed = self.db.set_app_access_code_active(code_id, data["active"])
        self.audit("app_code.activate" if data["active"] else "app_code.deactivate",
                   changed["code"], {"app": self.app_id})
        self.write({"status": "ok"})

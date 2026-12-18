"""
Administración de la plataforma asado (``/admin``): usuarios, sus apps,
códigos y ajustes de registro, bitácoras. La del IDE (cursos, CSV, invitados)
está en ``backend/apps/ide/handlers/admin.py``.
"""

import datetime
import re

from backend import clock
from backend.database import VALID_ROLES
from backend.platform.apps import ACCOUNT_APPS, APPS
from backend.database.registration_codes import registration_code_error
from backend.platform.handlers.auth import validate_identity
from backend.platform.handlers.base import BaseHandler, parse_int
from backend.security import validate_password_strength
from backend.sessions import sessions



def describe_user_agent(user_agent: str) -> str:
    """Resume el navegador y el sistema operativo del User-Agent."""
    # Heurística simple para mostrar algo legible en el historial de accesos.
    # No es seguridad: solo presentación. Se busca en minúsculas y por
    # marcadores característicos de cada motor.
    ua = (user_agent or "").strip()
    if not ua:
        return "Desconocido"

    lower = ua.lower()
    if "edg/" in lower:
        browser = "Edge"
    elif "opr/" in lower or "opera" in lower:
        browser = "Opera"
    elif "firefox/" in lower:
        browser = "Firefox"
    elif "chrome/" in lower or "crios/" in lower:
        browser = "Chrome"
    elif "safari/" in lower:
        browser = "Safari"
    elif lower.startswith("curl/"):
        browser = "curl"
    elif lower.startswith("python-urllib") or lower.startswith("python-requests"):
        browser = "Cliente Python"
    else:
        browser = "Otro"

    if "windows" in lower:
        system = "Windows"
    elif "android" in lower:
        system = "Android"
    elif "iphone" in lower or "ipad" in lower or "ios" in lower:
        system = "iOS"
    elif "mac os x" in lower or "macintosh" in lower:
        system = "macOS"
    elif "linux" in lower:
        system = "Linux"
    else:
        system = ""

    return f"{browser} en {system}" if system else browser


class CodeLimitsMixin:
    """Validación de los límites de un código nuevo (administración de asado
    y paneles de las apps)."""

    def code_limits(self, data: dict, max_uses_required: bool = False):
        """Límite de usos y vencimiento de un código nuevo (vacíos: sin
        límite y permanente). Devuelve None si ya respondió un error."""
        max_uses = None
        if data.get("max_uses") not in (None, ""):
            max_uses = parse_int(data.get("max_uses"))
            if not max_uses or max_uses < 1:
                self.write_error_json(400, "El límite de usos debe ser mayor que cero.")
                return None
        elif max_uses_required:
            self.write_error_json(400, "Indicá la cantidad de usos.")
            return None
        expires = None
        raw_expires = self.body_str(data, "expires_at").strip()
        if raw_expires:
            try:
                expires = datetime.date.fromisoformat(raw_expires)
            except ValueError:
                self.write_error_json(400, "La fecha de vencimiento debe tener el formato AAAA-MM-DD.")
                return None
            if expires < clock.today():
                self.write_error_json(400, "La fecha de vencimiento ya pasó.")
                return None
            # Vale todo el día indicado.
            expires = datetime.datetime.combine(expires, datetime.time.max).isoformat(sep=" ")
        return max_uses, expires


class AdminBaseHandler(CodeLimitsMixin, BaseHandler):
    def prepare(self):
        # Todos los endpoints de administración exigen el rol admin.
        # prepare() corre antes de cada verbo (GET/POST/PUT/DELETE). Si el
        # usuario no es admin, require_roles ya escribió 401/403 y finish()
        # evita que el handler siga ejecutándose.
        if not self.require_roles("admin"):
            self.finish()

    def id_from_body_or_query(self, data: dict, key: str):
        # Algunos clientes mandan los ids en el JSON y otros en la query
        # string. Se aceptan ambos y se valida que sean enteros.
        raw = data.get(key)
        if raw is None:
            raw = self.get_argument(key, None)
        return parse_int(raw)


class AdminUsersHandler(AdminBaseHandler):
    def get(self):
        # El listado completo puede ser enorme: si no hay búsqueda ni filtro
        # se pide explícitamente aplicar uno (requires_filter) para no
        # transferir todos los usuarios en cada apertura del panel.
        search = self.get_argument("q", "").strip()[:128]
        role = self.get_argument("role", "").strip().lower()
        filter_applied = self.get_argument("filtered", "").strip() in ("1", "true")

        # "todos" es un filtro explícito: se listan todos los roles.
        if role in ("all", "todos", "*"):
            role = ""
            filter_applied = True

        # El rol debe pertenecer a la lista blanca; si no, 400 en lugar de
        # devolver una lista vacía silenciosa.
        if role and role not in VALID_ROLES:
            self.write_error_json(400, "Tipo de usuario inválido.")
            return

        if not search and not role and not filter_applied:
            self.write({
                "status": "ok",
                "users": [],
                "requires_filter": True,
                "message": "Filtrá por nombre, email o tipo de usuario para ver el listado.",
            })
            return

        users = self.db.list_users(search, role)
        # Bloqueo activo de cada usuario (para el botón Bloquear/Desbloquear).
        blocks = self.db.blocked_user_ids([u["id"] for u in users])
        apps = self.db.apps_for_users([u["id"] for u in users])
        admin_apps = self.db.admin_apps_for_users([u["id"] for u in users])
        for u in users:
            u["block"] = blocks.get(u["id"])
            u["apps"] = apps.get(u["id"], [])
            u["admin_apps"] = admin_apps.get(u["id"], [])
        self.write({
            "status": "ok",
            "users": users,
            "requires_filter": False,
        })

    async def post(self):
        data = self.json_body()
        username = self.body_str(data, "username").strip()
        email = self.body_str(data, "email").strip().lower()
        password = self.body_str(data, "password")
        role = self.body_str(data, "role", "student")
        # Apps con las que nace la cuenta (ninguna por defecto). Soporte la
        # recibe toda cuenta; acá solo cuentan las apps habilitables.
        apps = data.get("apps") or []
        if not isinstance(apps, list) or any(a not in ACCOUNT_APPS for a in apps):
            self.write_error_json(400, "Elegí aplicaciones válidas.")
            return

        if not username or not email or not password:
            self.write_error_json(400, "Debe completar usuario, email y contraseña.")
            return

        # Mismas validaciones que el registro público: formato de identidad,
        # rol dentro de la lista blanca y política de contraseña.
        error = validate_identity(username, email)
        if error:
            self.write_error_json(400, error)
            return

        if role not in VALID_ROLES:
            self.write_error_json(400, "El rol debe ser 'student', 'teacher' o 'admin'.")
            return

        error = validate_password_strength(password, username, email)
        if error:
            self.write_error_json(400, error)
            return

        if self.db.user_identity_in_use(username, email):
            self.write_error_json(400, "El nombre de usuario o email ya está en uso.")
            return

        try:
            # create_user también crea las plantillas del nuevo espacio.
            user = await self.run_blocking(self.db.create_user, username, email, password, role,
                                           sorted(set(apps)))
        except Exception as exc:
            print(f"[admin] Error al crear usuario: {exc}")
            self.write_error_json(500, "No se pudo crear el usuario.")
            return

        self.audit("user.create", username,
                   {"user_id": user.get("id"), "email": email, "role": role, "apps": sorted(set(apps))})
        self.write({"status": "ok", "user": user})

    def put(self):
        data = self.json_body()
        user_id = parse_int(data.get("id"))
        if user_id is None:
            self.write_error_json(400, "ID de usuario inválido.")
            return

        username = self.body_str(data, "username").strip()
        email = self.body_str(data, "email").strip().lower()
        role = self.body_str(data, "role").strip().lower()

        if not username or not email or not role:
            self.write_error_json(400, "Debe completar usuario, email y rol.")
            return

        error = validate_identity(username, email)
        if error:
            self.write_error_json(400, error)
            return

        if role not in VALID_ROLES:
            self.write_error_json(400, "Rol inválido. Debe ser 'student', 'teacher' o 'admin'.")
            return

        current_user = self.db.get_user_by_id(user_id)
        if not current_user:
            self.write_error_json(404, "Usuario no encontrado.")
            return

        # Protecciones para no quedarse sin administradores: un admin no
        # puede quitarse el rol a sí mismo ni degradar al último que queda.
        if current_user["role"] == "admin" and role != "admin":
            if user_id == self.current_user["id"]:
                self.write_error_json(400, "No podés quitarte a vos mismo el rol de administrador.")
                return
            if self.db.count_users_with_role("admin") <= 1:
                self.write_error_json(400, "Debe quedar al menos un administrador.")
                return

        # exclude_user_id permite conservar el propio username/email.
        if self.db.user_identity_in_use(username, email, exclude_user_id=user_id):
            self.write_error_json(400, "El nombre de usuario o email ya está en uso por otra cuenta.")
            return

        try:
            updated = self.db.update_user(user_id, username, email, role)
        except Exception as exc:
            print(f"[admin] Error al actualizar usuario: {exc}")
            self.write_error_json(500, "No se pudo actualizar el usuario.")
            return

        # Refrescar las sesiones abiertas para que el cambio de nombre o rol
        # se aplique sin esperar a que el usuario vuelva a entrar.
        if updated:
            sessions.update_user(updated)

        # Solo los campos que cambiaron, con el valor anterior y el nuevo.
        changes = {
            field: {"antes": current_user.get(field), "despues": value}
            for field, value in (("username", username), ("email", email), ("role", role))
            if current_user.get(field) != value
        }
        self.audit("user.update", username, {"user_id": user_id, "cambios": changes})
        self.write({"status": "ok", "user": updated})


class AdminUserResetPasswordHandler(AdminBaseHandler):
    async def post(self):
        data = self.json_body()
        user_id = parse_int(data.get("user_id"))
        if user_id is None:
            self.write_error_json(400, "ID de usuario inválido.")
            return

        target_user = self.db.get_user_by_id(user_id)
        if not target_user:
            self.write_error_json(404, "Usuario no encontrado.")
            return

        new_password = self.body_str(data, "new_password")
        # La política se valida contra los datos del usuario objetivo, no los
        # del admin que hace el cambio.
        error = validate_password_strength(new_password, target_user["username"], target_user["email"])
        if error:
            self.write_error_json(400, error)
            return

        if not await self.run_blocking(self.db.set_user_password, user_id, new_password):
            self.write_error_json(500, "No se pudo actualizar la contraseña.")
            return

        # Un reset administrativo cierra TODAS las sesiones del usuario: si la
        # cuenta estaba comprometida, el atacante queda fuera.
        sessions.invalidate_user(user_id)
        # Auditoría: quién cambió la clave de quién, desde qué IP y con qué
        # navegador. actor_role queda como "admin".
        await self.run_blocking(
            self.db.record_password_reset, target_user, self.current_user, "admin",
            None, self.get_client_ip(), self.get_user_agent(),
        )
        self.audit("user.reset_password", target_user["username"], {"user_id": user_id})
        self.write({
            "status": "ok",
            "message": f"Contraseña de {target_user['username']} restablecida exitosamente.",
        })


class AdminUserLoginHistoryHandler(AdminBaseHandler):
    def get(self):
        user_id = parse_int(self.get_argument("user_id", None))
        if user_id is None:
            self.write_error_json(400, "ID de usuario inválido.")
            return

        target_user = self.db.get_user_by_id(user_id)
        if not target_user:
            self.write_error_json(404, "Usuario no encontrado.")
            return

        history = self.db.list_login_history(user_id, limit=50)
        # Se agrega una descripción legible del navegador/SO; el User-Agent
        # crudo también se devuelve para auditoría técnica.
        for item in history:
            item["user_agent_desc"] = describe_user_agent(item.get("user_agent", ""))

        self.write({
            "status": "ok",
            "user": {"id": target_user["id"], "username": target_user["username"]},
            "history": history,
        })


class AdminLogsHandler(AdminBaseHandler):
    """Bitácoras paginadas y filtradas en el servidor.

    GET /api/admin/logs/<tipo>?page=&page_size=&q=&from=&to=&...

    - logins: inicios de sesión (role, success=ok|fail).
    - actions: acciones (role, action=categoría o clave exacta).
    - executions: ejecuciones de usuarios (role, status, end_reason).
    - guest-executions: ejecuciones de invitados (status, end_reason).
    - password-resets: cambios de clave hechos por otra persona (role).

    Los listados de ejecuciones no traen código ni salida; se piden con
    /api/admin/logs/executions/<id>.
    """

    ROLE_FILTERS = {"", "student", "teacher", "admin", "app_admin", "guest", "system", "consola"}

    def get(self, kind):
        args = {
            "q": self.get_argument("q", ""),
            "date_from": self.get_argument("from", ""),
            "date_to": self.get_argument("to", ""),
            "page": self.get_argument("page", "1"),
            "page_size": self.get_argument("page_size", "25"),
        }
        role = self.get_argument("role", "").strip().lower()
        if role not in self.ROLE_FILTERS:
            self.write_error_json(400, "Rol inválido.")
            return

        if kind == "logins":
            result = self.db.list_logins(role=role, success=self.get_argument("success", ""), **args)
        elif kind == "actions":
            action = self.get_argument("action", "").strip()[:48]
            if action and not re.fullmatch(r"[a-z_]+(\.[a-z_]+)?", action):
                self.write_error_json(400, "Acción inválida.")
                return
            result = self.db.list_actions(role=role, action=action, **args)
        elif kind in ("executions", "guest-executions"):
            result = self.db.list_executions(
                scope="guests" if kind == "guest-executions" else "users",
                role=role,
                status=self.get_argument("status", "").strip()[:16],
                end_reason=self.get_argument("end_reason", "").strip()[:32],
                **args,
            )
        elif kind == "password-resets":
            result = self.db.list_password_resets_paged(actor_role=role, **args)
        else:
            self.write_error_json(404, "Bitácora inexistente.")
            return

        # Navegador legible para las tablas que guardan el User-Agent.
        for item in result["items"]:
            if "user_agent" in item:
                item["user_agent_desc"] = describe_user_agent(item["user_agent"])
        self.write({"status": "ok", **result})


class AdminRegistrationCodesHandler(AdminBaseHandler):
    """Códigos de registro de cursadas (lo mismo que listar/crear/activar/
    desactivar-codigo de ./gestionar.sh). No se borran: un código usado queda
    referenciado por los alumnos que se registraron con él; se desactiva."""

    def get(self):
        self.write({"status": "ok", "codes": self.db.list_registration_codes()})

    def post(self):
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
        if not self.db.create_registration_code(code, description, expires, max_uses):
            self.write_error_json(409, f"El código '{code}' ya existe.")
            return
        self.audit("registration_code.create", code,
                   {"description": description, "max_uses": max_uses, "expires_at": expires})
        self.write({"status": "ok", "message": "Código de registro creado."})

    def patch(self):
        # Activar o desactivar un código existente.
        data = self.json_body()
        code = self.body_str(data, "code").strip()
        if not code or not isinstance(data.get("active"), bool):
            self.write_error_json(400, "Se requiere el código y el estado (active).")
            return
        if not self.db.set_registration_code_active(code, data["active"]):
            self.write_error_json(404, f"No existe el código '{code}'.")
            return
        self.audit("registration_code.activate" if data["active"] else "registration_code.deactivate", code)
        self.write({"status": "ok"})


# Ajustes de la plataforma editables desde el panel: clave → tipo.
EDITABLE_SETTINGS = {"registration_requires_code": bool}


class AdminSettingsHandler(AdminBaseHandler):
    """Ajustes de la plataforma (por ahora, si el registro exige código)."""

    def get(self):
        self.write({"status": "ok", "settings": {
            "registration_requires_code": bool(self.db.get_setting("registration_requires_code", True)),
        }})

    def put(self):
        data = self.json_body()
        changed = {}
        for key, kind in EDITABLE_SETTINGS.items():
            if key in data:
                if not isinstance(data[key], kind):
                    self.write_error_json(400, f"Valor inválido para {key}.")
                    return
                self.db.set_setting(key, data[key], self.current_user)
                changed[key] = data[key]
        if not changed:
            self.write_error_json(400, "No hay ajustes para cambiar.")
            return
        self.audit("settings.update", ", ".join(changed), changed)
        self.get()


class AdminUserAppsHandler(AdminBaseHandler):
    """Habilita o deshabilita una app de asado para un usuario."""

    def put(self):
        data = self.json_body()
        user_id = parse_int(data.get("user_id"))
        app = self.body_str(data, "app").strip()
        enabled = data.get("enabled")
        if user_id is None or app not in APPS or not isinstance(enabled, bool):
            self.write_error_json(400, "Usuario, app o estado inválido.")
            return
        user = self.db.get_user_by_id(user_id)
        if not user or user["role"] == "guest":
            self.write_error_json(404, "Usuario inexistente.")
            return
        self.db.set_user_app(user_id, app, enabled)
        self.audit("user.apps", user["username"], {"app": app, "habilitada": enabled})
        self.write({"status": "ok", "apps": self.db.list_user_apps(user_id)})


class AdminUserAppAdminsHandler(AdminBaseHandler):
    """Nombra o quita administradores de una app con panel propio (por
    ahora, Pampero SQL). Solo estudiantes y docentes: los administradores
    de asado ya entran a todos los paneles."""

    def put(self):
        data = self.json_body()
        user_id = parse_int(data.get("user_id"))
        app = self.body_str(data, "app").strip()
        admin = data.get("admin")
        if user_id is None or app not in APPS or not APPS[app].get("app_admins") or not isinstance(admin, bool):
            self.write_error_json(400, "Usuario, app o estado inválido.")
            return
        user = self.db.get_user_by_id(user_id)
        if not user or user["role"] not in ("student", "teacher"):
            self.write_error_json(400, "Solo se puede nombrar administradores de una app a estudiantes y docentes.")
            return
        self.db.set_app_admin(user_id, app, admin, self.current_user.get("username") or "")
        self.audit("user.app_admin", user["username"], {"app": app, "administra": admin})
        self.write({"status": "ok", "admin_apps": self.db.admin_apps_for_users([user_id]).get(user_id, [])})


class AdminAppsHandler(AdminBaseHandler):
    """Apps de asado (para los paneles). Ninguna nace habilitada: se
    habilitan con un código de acceso o desde la administración."""

    def get(self):
        apps = [
            {"id": app_id, "name": app["name"], "guest": app["guest"],
             "platform_feature": bool(app.get("platform_feature")),
             "app_admins": bool(app.get("app_admins"))}
            for app_id, app in APPS.items()
        ]
        self.write({"status": "ok", "apps": apps})


class AdminAppCodesHandler(AdminBaseHandler):
    """Códigos de acceso de cada app (p. ej., uno por materia). No se
    borran: quedan referenciados por las cuentas que los usaron."""

    def get(self):
        app = self.get_argument("app", "").strip()
        self.write({"status": "ok", "codes": self.db.list_app_access_codes(app if app in APPS else "")})

    def post(self):
        data = self.json_body()
        app = self.body_str(data, "app").strip()
        if app not in APPS or APPS[app].get("platform_feature"):
            self.write_error_json(400, "Elegí una aplicación válida.")
            return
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
        if not self.db.create_app_access_code(app, code, description, expires, max_uses,
                                              self.current_user.get("username")):
            self.write_error_json(409, f"El código '{code.upper()}' ya existe.")
            return
        self.audit("app_code.create", code.upper(),
                   {"app": app, "max_uses": max_uses, "expires_at": expires})
        self.write({"status": "ok", "message": "Código de acceso creado."})

    def patch(self):
        data = self.json_body()
        code_id = parse_int(data.get("id"))
        if not code_id or not isinstance(data.get("active"), bool):
            self.write_error_json(400, "Se requiere el código y el estado (active).")
            return
        changed = self.db.set_app_access_code_active(code_id, data["active"])
        if not changed:
            self.write_error_json(404, "No existe ese código.")
            return
        self.audit("app_code.activate" if data["active"] else "app_code.deactivate",
                   changed["code"], {"app": changed["app"]})
        self.write({"status": "ok"})


class AdminGuestCodesHandler(AdminBaseHandler):
    """Códigos de invitado de cada app (sin cuenta, una vez por dispositivo)."""

    def get(self):
        self.write({"status": "ok", "guest_codes": self.db.list_guest_codes()})

    def post(self):
        data = self.json_body()
        app = self.body_str(data, "app").strip() or "ide"
        if app not in APPS or not APPS[app]["guest"]:
            self.write_error_json(400, "Esa aplicación no admite invitados.")
            return
        code = self.body_str(data, "code").strip()
        if not code or len(code) > 64 or any(ch.isspace() for ch in code):
            self.write_error_json(400, "El código es obligatorio, de hasta 64 caracteres y sin espacios.")
            return
        limits = self.code_limits(data, max_uses_required=True)
        if limits is None:
            return
        max_uses, expires = limits
        description = self.body_str(data, "description").strip()
        try:
            code_id = self.db.create_guest_code(code, max_uses=max_uses, description=description,
                                                expires_at=expires, app=app)
        except Exception:
            self.write_error_json(409, f"El código '{code.upper()}' ya existe.")
            return
        self.audit("guest_code.create", code.upper(),
                   {"id": code_id, "app": app, "max_uses": max_uses, "expires_at": expires})
        self.write({"status": "ok", "id": code_id, "message": "Código de invitado creado."})

    def delete(self):
        code_id = parse_int(self.get_argument("id", None))
        if not code_id:
            self.write_error_json(400, "ID inválido.")
            return
        deleted = self.db.delete_guest_code(code_id)
        if deleted:
            self.audit("guest_code.delete", str(code_id), {"id": code_id})
        self.write({"status": "ok", "deleted": deleted})

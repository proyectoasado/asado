"""
Autenticación: login, registro, logout, sesión actual y cambio de contraseña.
"""

import re
import secrets
import time

from backend import captcha, config, notifications, ratelimit
from backend.database.access_codes import RedeemError
from backend.database.courses import CourseCodeError
from backend.platform import app_activity
from backend.platform.apps import APPS, guest_max_uses, public_catalog
from backend.platform.handlers.base import BaseHandler
from backend.security import (
    check_login_lockout,
    format_wait,
    normalize_user_path,
    password_policy,
    validate_password_strength,
    verify_turnstile,
)
from backend.sessions import sessions
from backend.version import __version__

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,64}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
# Nombre con el que se registran en login_history los códigos de registro
# inválidos (no es un usuario válido: contiene paréntesis).
REGISTRATION_ATTEMPT_USERNAME = "(registro)"
TURNSTILE_FIELDS = ("captcha", "altcha", "cf-turnstile-response", "cf_turnstile_response", "turnstile_token")


def validate_identity(username: str, email: str):
    """Devuelve un mensaje de error si el usuario o email no son válidos."""
    # Lista blanca estricta: 3-64 caracteres, letras/números/punto/guion y
    # guion bajo. Evita espacios, unicode raro, "/" y caracteres de control.
    if not USERNAME_RE.match(username):
        return ("El usuario debe tener entre 3 y 64 caracteres "
                "(letras, números, punto, guion o guion bajo).")
    # Validación pragmática de email (no RFC completa): algo@algo.algo, sin
    # espacios ni una segunda @, y con tope de longitud.
    if len(email) > 128 or not EMAIL_RE.match(email):
        return "El correo electrónico no es válido."
    return None


class AuthBaseHandler(BaseHandler):
    def turnstile_token(self, data: dict) -> str:
        # El widget de Turnstile puede enviar el token con distintos nombres
        # según cómo se integre; se aceptan los tres y se toma el primero.
        for field in TURNSTILE_FIELDS:
            value = data.get(field)
            if isinstance(value, str) and value:
                return value
        return ""

    async def check_turnstile(self, data: dict) -> bool:
        """Verifica el token anti-bot y, si falla, escribe el 400."""
        # turnstile_failed=True permite al frontend resetear el widget.
        ok, message = await captcha.verify(self.turnstile_token(data), self.get_client_ip())
        if not ok:
            self.write_error_json(400, message, turnstile_failed=True)
        return ok

    async def reject_if_blocked(self, user: dict = None, device_id: str = "") -> bool:
        """Si un bloqueo activo alcanza al usuario, a la IP o al dispositivo,
        responde 403 (con ``blocked`` para que el frontend ofrezca el
        formulario de soporte) y devuelve True. Los bloqueos por IP no se
        aplican a administradores, para que nunca queden todos afuera. El
        motivo es interno: no se muestra."""
        ip = self.get_client_ip()
        is_admin = bool(user and user.get("role") == "admin")
        block = await self.run_blocking(
            self.db.find_active_block,
            user["id"] if user else None,
            "" if is_admin else ip,
            device_id,
        )
        if not block:
            return False
        self.audit("access.denied", (user or {}).get("username") or ip,
                   {"block_id": block["id"], "kind": block["kind"]},
                   actor=user or {"username": "(anónimo)"})
        self.write_error_json(
            403,
            "Tu acceso está bloqueado. Si creés que es un error, escribinos desde el "
            "formulario de soporte.",
            blocked=True,
        )
        return True

    def start_session(self, user: dict) -> str:
        # Crea la sesión en el almacén y deja la cookie firmada en la
        # respuesta. El token también se devuelve en el JSON para clientes que
        # usan Authorization: Bearer.
        token = sessions.create(user)
        self.set_session_cookie(token)
        return token


class LoginHandler(AuthBaseHandler):
    async def post(self):
        data = self.json_body()
        # Se recortan los campos antes de usarlos: username a 128 (el máximo
        # de la columna) y la contraseña se deja tal cual (los espacios
        # internos pueden ser válidos; la política rechaza extremos).
        username = self.body_str(data, "username").strip()[:128]
        password = self.body_str(data, "password")
        ip = self.get_client_ip()
        user_agent = self.get_user_agent()

        if not username or not password:
            self.write_error_json(400, "Completá usuario y contraseña.")
            return

        # 1. Bloqueo por intentos fallidos (antes de gastar CPU en el hash).
        # Se busca el usuario para usar el nombre canónico como clave: así
        # "Juan" y "juan" comparten contador, y el email apunta al username.
        candidate = await self.run_blocking(self.db.get_user_by_username, username)
        rate_key = candidate["username"] if candidate else username
        wait = await self.run_blocking(check_login_lockout, self.db, rate_key, ip)
        if wait > 0:
            # Retry-After es el estándar HTTP para indicar cuándo reintentar.
            self.set_header("Retry-After", str(wait))
            self.write_error_json(
                429,
                f"Demasiados intentos fallidos. Intentá nuevamente en {format_wait(wait)}.",
                retry_after=wait,
            )
            return

        # 2. Verificación anti-bot.
        if not await self.check_turnstile(data):
            return

        # 3. Credenciales (el hash corre fuera del event loop).
        user = await self.run_blocking(self.db.authenticate_user, username, password)
        if not user:
            # Se registra el fallo con el id si el usuario existe; si no,
            # user_id NULL pero el username intentado queda para el bloqueo.
            await self.run_blocking(
                self.db.record_login,
                candidate["id"] if candidate else None,
                rate_key, ip, user_agent, False,
            )
            # Mensaje genérico: no distingue usuario inexistente de clave
            # incorrecta (evita enumeración de cuentas).
            self.write_error_json(401, "Usuario o contraseña incorrectos.")
            return

        # Credenciales correctas pero cuenta o IP bloqueada.
        if await self.reject_if_blocked(user):
            return

        # Con mails activos, una cuenta registrada sin confirmar el email no
        # entra hasta tocar el enlace (se puede pedir otro).
        if config.MAIL_ENABLED and not user.get("email_verified", True):
            self.write_error_json(
                403,
                "Tenés que confirmar tu email antes de ingresar. Revisá tu correo "
                "(también la carpeta de spam) o pedí otro enlace.",
                email_unverified=True,
            )
            return

        # Login exitoso: se registra para "último ingreso" y para reiniciar el
        # contador de fallos por usuario.
        await self.run_blocking(
            self.db.record_login, user["id"], user["username"], ip, user_agent, True
        )
        token = self.start_session(user)
        self.write({"status": "ok", "token": token, "user": user})


class RegisterHandler(AuthBaseHandler):
    async def post(self):
        # El registro público se puede desactivar por configuración (por
        # ejemplo, si las cuentas las crea la cátedra).
        if not config.ALLOW_REGISTRATION:
            self.write_error_json(403, "El registro de cuentas está deshabilitado. "
                                       "Pedí una cuenta a un administrador.")
            return

        data = self.json_body()
        # El email se normaliza a minúsculas para que la unicidad no dependa
        # de mayúsculas.
        username = self.body_str(data, "username").strip()
        email = self.body_str(data, "email").strip().lower()
        password = self.body_str(data, "password")
        code = self.body_str(data, "registration_code").strip()
        ip = self.get_client_ip()
        user_agent = self.get_user_agent()

        # El código de registro se exige si así lo configuró un administrador
        # (panel de asado → Códigos de registro). Si no se exige pero se
        # ingresa uno, igual se valida y se descuenta.
        requires_code = bool(await self.run_blocking(
            self.db.get_setting, "registration_requires_code", True))
        if not username or not email or not password or (requires_code and not code):
            self.write_error_json(400, "Completá usuario, email, contraseña y código de registro."
                                  if requires_code else "Completá usuario, email y contraseña.")
            return

        # Validación de formato + política de contraseña antes de tocar la
        # base o hacer trabajo costoso.
        error = validate_identity(username, email) or validate_password_strength(password, username, email)
        if error:
            self.write_error_json(400, error)
            return

        # Los códigos inválidos cuentan como intentos fallidos de la IP para
        # que no se puedan adivinar por fuerza bruta.
        wait = await self.run_blocking(check_login_lockout, self.db, "", ip)
        if wait > 0:
            self.set_header("Retry-After", str(wait))
            self.write_error_json(
                429,
                f"Demasiados intentos fallidos. Intentá nuevamente en {format_wait(wait)}.",
                retry_after=wait,
            )
            return

        if not await self.check_turnstile(data):
            return

        if await self.reject_if_blocked():
            return

        # Comprobación temprana de duplicados para dar un error claro. La
        # garantía final son los índices UNIQUE; si dos registros empatan, uno
        # falla en el INSERT y se responde 500 genérico.
        if await self.run_blocking(self.db.user_identity_in_use, username, email):
            self.write_error_json(400, "El nombre de usuario o email ya está en uso.")
            return

        try:
            # El alta y el consumo del código ocurren en una transacción:
            # un código con cupo no se puede usar de más.
            user = await self.run_blocking(
                self.db.register_user_with_code, username, email, password, code,
                not config.MAIL_ENABLED,
            )
        except Exception as exc:
            # El detalle va al log del servidor, no al cliente.
            print(f"[auth] Error al registrar usuario: {exc}")
            self.write_error_json(500, "No se pudo registrar el usuario. Intentá nuevamente.")
            return

        if user is None:
            # El código era inválido, estaba vencido, inactivo o sin cupo. Se
            # registra el intento con un username ficticio entre paréntesis,
            # que no puede colisionar con un usuario real.
            await self.run_blocking(
                self.db.record_login, None, REGISTRATION_ATTEMPT_USERNAME, ip, user_agent, False
            )
            self.write_error_json(400, "El código de registro no es válido o ya no está vigente. "
                                       "Pedíselo a tu docente.")
            return

        if config.MAIL_ENABLED:
            # La cuenta queda pendiente: se manda el enlace de confirmación y
            # no se inicia sesión.
            sent = await self.run_blocking(send_verification_link, self.db, user)
            self.audit("auth.register", user["username"],
                       {"registration_code": code, "verificacion": "enviada" if sent else "falló"},
                       actor=user)
            self.write({
                "status": "ok",
                "verification_required": True,
                "message": (
                    f"Te enviamos un mail a {user['email']} para confirmar tu cuenta. "
                    "Tocá el enlace y después ingresá."
                    if sent else
                    "Tu cuenta se creó, pero no pudimos enviar el mail de confirmación. "
                    "Pedí otro enlace desde Iniciar sesión en unos minutos."
                ),
            })
            return

        await self.run_blocking(
            self.db.record_login, user["id"], user["username"], ip, user_agent, True
        )

        self.audit("auth.register", user["username"], {"registration_code": code}, actor=user)
        # El alta deja la sesión iniciada: el estudiante entra directo al IDE.
        token = self.start_session(user)
        self.write({"status": "ok", "token": token, "user": user})


class GuestLoginHandler(AuthBaseHandler):
    async def post(self):
        data = self.json_body()
        guest_code = self.body_str(data, "guest_code").strip()
        device_id = self.body_str(data, "device_id").strip()
        ip = self.get_client_ip()
        user_agent = self.get_user_agent()

        # App a la que se entra como invitado (por ahora, solo el IDE).
        app = self.body_str(data, "app").strip() or "ide"

        if not guest_code or not device_id:
            self.write_error_json(400, "Se requiere código de invitado y device_id.")
            return
        if app not in APPS or not APPS[app]["guest"]:
            self.write_error_json(400, "Esta aplicación no admite invitados.")
            return

        # 1. Rate limiting por IP contra fuerza bruta
        wait = await self.run_blocking(check_login_lockout, self.db, "", ip)
        if wait > 0:
            self.set_header("Retry-After", str(wait))
            self.write_error_json(429, f"Demasiados intentos. Esperá {format_wait(wait)}.", retry_after=wait)
            return

        # 2. Turnstile anti-bot
        if not await self.check_turnstile(data):
            return

        # Bloqueos por IP o por dispositivo.
        if await self.reject_if_blocked(device_id=device_id):
            return

        # 3. ¿Este dispositivo ya usó el código? Entonces vuelve a entrar
        #    mientras le queden ejecuciones: con el mismo invitado si todavía
        #    existe, o con uno nuevo (y la copia de archivos del navegador) si
        #    ya se purgó. No consume otro uso del código.
        try:
            previous = await self.run_blocking(self.db.find_guest_claim, guest_code, device_id, app)
            if previous:
                await self.run_blocking(self.db.check_guest_code_usable, previous)
        except ValueError as val_err:
            await self.run_blocking(self.db.record_login, None, "(guest)", ip, user_agent, False)
            self.write_error_json(400, str(val_err))
            return

        restored_files = 0
        resumed = False
        if previous:
            used = await self.run_blocking(self.db.guest_uses, app, previous["code"], device_id)
            max_uses = guest_max_uses(app)
            if max_uses is not None and used >= max_uses:
                await self.run_blocking(self.db.record_login, None, "(guest)", ip, user_agent, False)
                label = APPS[app].get("guest_usage_label", "usos")
                self.write_error_json(
                    400,
                    f"Ya usaste las {max_uses} {label} de este código en este dispositivo.",
                )
                return
            guest_user = None
            if previous["user_id"]:
                guest_user = await self.run_blocking(self.db.get_user_by_id, previous["user_id"])
                resumed = guest_user is not None
            if guest_user is None:
                try:
                    guest_user = await self.run_blocking(self._create_guest_user)
                    await self.run_blocking(self.db.relink_guest_claim, previous["claim_id"], guest_user["id"])
                    local_files = clean_guest_files(data.get("local_files"))
                    if local_files:
                        restored_files = await self.run_blocking(
                            self.db.replace_guest_files, guest_user["id"], local_files
                        )
                except Exception as exc:
                    if guest_user:
                        await self.run_blocking(self.db.delete_user, guest_user["id"])
                    print(f"[auth] Error al volver a entrar como invitado: {exc}")
                    self.write_error_json(500, "No se pudo procesar el acceso de invitado.")
                    return
            claim = {"id": previous["id"], "code": previous["code"]}
        else:
            # 4. Primer uso en este dispositivo: invitado nuevo y un uso más
            #    del código.
            guest_user = None
            try:
                guest_user = await self.run_blocking(self._create_guest_user)
                claim = await self.run_blocking(
                    self.db.claim_guest_code,
                    guest_code,
                    device_id,
                    guest_user["id"],
                    app,
                )
                if not claim:
                    await self.run_blocking(self.db.delete_user, guest_user["id"])
                    await self.run_blocking(self.db.record_login, None, "(guest)", ip, user_agent, False)
                    self.write_error_json(400, "El código de invitado no es válido o ya no está disponible.")
                    return

            except ValueError as val_err:
                if guest_user:
                    await self.run_blocking(self.db.delete_user, guest_user["id"])
                await self.run_blocking(self.db.record_login, None, "(guest)", ip, user_agent, False)
                self.write_error_json(400, str(val_err))
                return
            except Exception as exc:
                if guest_user:
                    await self.run_blocking(self.db.delete_user, guest_user["id"])
                print(f"[auth] Error en guest login: {exc}")
                self.write_error_json(500, "No se pudo procesar el acceso de invitado.")
                return

        guest_user["guest_code_id"] = claim["id"]
        guest_user["device_id"] = device_id
        guest_user["guest_code"] = claim["code"]
        guest_user["guest_app"] = app
        # Vencimiento absoluto de la sesión de invitado (lo controla
        # sessions.get_user). No se renueva con la actividad; cada ingreso
        # abre una sesión nueva de GUEST_SESSION_HOURS.
        guest_user["guest_expires_at"] = time.time() + config.GUEST_SESSION_HOURS * 3600

        await self.run_blocking(
            self.db.record_login, guest_user["id"], guest_user["username"], ip, user_agent, True
        )
        details = {"device_id": device_id}
        if previous:
            details["reingreso"] = "mismo invitado" if resumed else f"restaurados {restored_files} archivos"
        self.audit("guest.login", claim["code"], details, actor=guest_user)
        token = self.start_session(guest_user)
        info = guest_info(self.db, guest_user)
        info["resumed"] = resumed
        info["restored_files"] = restored_files
        self.write({
            "status": "ok",
            "token": token,
            "user": guest_user,
            "guest_info": info,
        })

    def _create_guest_user(self):
        """Usuario efímero con nombre y clave aleatorios (nunca se usan)."""
        username = f"guest_{secrets.token_hex(6)}"
        return self.db.create_user(username, f"{username}@guest.local",
                                   secrets.token_urlsafe(24), "guest")


# Límite de la copia local que manda el navegador al volver a entrar.
GUEST_RESTORE_MAX_FILES = 200


def clean_guest_files(raw) -> list:
    """Valida la copia de archivos que guardó el navegador del invitado:
    rutas normalizadas, tamaño y líneas dentro de los límites de invitados."""
    if not isinstance(raw, list):
        return []
    clean, seen = [], set()
    for item in raw[:GUEST_RESTORE_MAX_FILES]:
        if not isinstance(item, dict):
            continue
        path = normalize_user_path(item.get("path"))
        if not path or path in seen:
            continue
        is_folder = bool(item.get("is_folder"))
        content = "" if is_folder else item.get("content")
        if not isinstance(content, str):
            continue
        if len(content.encode("utf-8")) > config.MAX_FILE_SIZE_KB * 1024 or content.count("\n") >= 1000:
            continue
        if not is_folder and not path.endswith((".c", ".h")):
            continue
        seen.add(path)
        clean.append({"path": path, "content": content, "is_folder": is_folder})
    return clean


def guest_info(db, user: dict) -> dict:
    """Tiempo y cupo que le quedan a un invitado, calculados en el servidor:
    el vencimiento está en la sesión y el cupo se cuenta en la base (en el
    IDE, las ejecuciones de execution_logs; en las apps del gateway,
    app_guest_usage). Así refrescar o abrir otra pestaña no los reinicia.

    ``remaining_executions`` y ``max_executions`` conservan su nombre por
    compatibilidad: valen para el cupo de la app del invitado, sea cual sea
    (``usage_label`` dice qué se cuenta)."""
    app = user.get("guest_app") or "ide"
    expires_at = float(user.get("guest_expires_at") or 0)
    if app == "ide":
        used = db.guest_executions_used(user)
    else:
        used = db.app_guest_uses(app, user.get("guest_code") or "", user.get("device_id") or "")
    max_uses = guest_max_uses(app) or 0
    return {
        "app": app,
        "remaining_seconds": max(0, int(expires_at - time.time())) if expires_at else 0,
        "remaining_executions": max(0, max_uses - used),
        "max_executions": max_uses,
        "usage_label": (APPS.get(app) or {}).get("guest_usage_label", "usos"),
        "session_hours": config.GUEST_SESSION_HOURS,
    }


class MeHandler(BaseHandler):
    def get(self):
        user = self.require_user()
        if user:
            resp = {"status": "ok", "user": user}
            if user.get("role") == "guest":
                resp["guest_info"] = guest_info(self.db, user)
            self.write(resp)


class LogoutHandler(BaseHandler):
    async def post(self):
        user = self.current_user
        token = self.get_request_token()
        if user:
            self.audit("guest.logout" if user.get("role") == "guest" else "auth.logout",
                       user["username"], actor=user)
        if user and user.get("role") == "guest":
            try:
                await self.run_blocking(self.db.delete_user, user["id"])
            except Exception as e:
                print(f"[auth] Error al purgar usuario invitado: {e}")
        sessions.destroy(token)
        self.clear_session_cookie()
        self.write({"status": "ok"})


class ChangePasswordHandler(BaseHandler):
    async def post(self):
        user = self.require_user()
        if not user:
            return

        data = self.json_body()
        current_password = self.body_str(data, "current_password")
        new_password = self.body_str(data, "new_password")

        if not current_password or not new_password:
            self.write_error_json(400, "Debe completar la contraseña actual y la nueva.")
            return

        # Exigir la contraseña actual es lo que impide que alguien con una
        # sesión robada cambie la clave sin conocerla.
        if current_password == new_password:
            self.write_error_json(400, "La nueva contraseña debe ser diferente a la actual.")
            return

        error = validate_password_strength(new_password, user["username"], user.get("email", ""))
        if error:
            self.write_error_json(400, error)
            return

        # change_password verifica la actual y, si coincide, guarda el hash
        # nuevo. Todo el cálculo costoso va al executor.
        changed = await self.run_blocking(
            self.db.change_password, user["id"], current_password, new_password
        )
        if not changed:
            self.write_error_json(400, "La contraseña actual es incorrecta.")
            return

        # Cerrar el resto de las sesiones abiertas del usuario.
        # Se conserva la sesión actual (except_token) para que el navegador
        # que hizo el cambio siga funcionando; cualquier otra sesión robada
        # queda invalidada.
        sessions.invalidate_user(user["id"], except_token=self.get_request_token())
        self.audit("auth.change_password", user["username"])
        self.write({"status": "ok", "message": "Contraseña actualizada con éxito."})


class ConfigHandler(BaseHandler):
    """Configuración pública que necesita el frontend antes del login."""

    def get(self):
        # Solo datos no sensibles: límites de UI, si el registro está abierto,
        # la site key pública de Turnstile y la política de contraseñas. El
        # secret de Turnstile y la configuración de sesiones nunca se exponen.
        self.set_header("Cache-Control", "no-store")
        self.write({
            "max_open_files": config.MAX_OPEN_FILES,
            "max_terminals_per_user": config.MAX_CONCURRENT_RUNS_PER_USER,
            "allow_registration": config.ALLOW_REGISTRATION,
            "captcha_provider": config.CAPTCHA_PROVIDER,
            "turnstile_site_key": (config.CLOUDFLARE_TURNSTILE_SITE_KEY
                                   if config.CAPTCHA_PROVIDER == "turnstile" else ""),
            "password_policy": password_policy(),
            "guest_session_hours": config.GUEST_SESSION_HOURS,
            "guest_max_executions": config.GUEST_MAX_EXECUTIONS,
            # Cupo de invitado de cada app que admite invitados.
            "guest_limits": {app_id: {"max_uses": guest_max_uses(app_id),
                                      "label": app.get("guest_usage_label", "usos")}
                             for app_id, app in APPS.items() if app["guest"]},
            "registration_requires_code": bool(self.db.get_setting("registration_requires_code", True)),
            # Con mails activos hay verificación de email y "Olvidé mi contraseña".
            "mail_enabled": config.MAIL_ENABLED,
            "version": __version__,
            # AGPL: enlace al código fuente de esta instalación.
            "source_code_url": config.SOURCE_CODE_URL,
            # Vacío: el inicio no muestra cómo pedir un código de registro.
            "registration_contact_email": config.REGISTRATION_CONTACT_EMAIL,
            # Zona horaria en que la API devuelve y filtra las fechas.
            "timezone": config.TIMEZONE,
        })


# --------------------------------------------------------------------
# Verificación de email y restablecimiento de contraseña por mail
# --------------------------------------------------------------------
# Pedidos de enlaces por usuario y por hora (verificación o restablecer).
EMAIL_LINKS_PER_HOUR = 3


def send_verification_link(db, user: dict) -> bool:
    token = db.create_email_token(user["id"], "verify", config.EMAIL_VERIFY_HOURS * 60)
    return notifications.send_verification(user, token)


def send_reset_link(db, user: dict) -> bool:
    token = db.create_email_token(user["id"], "reset", config.PASSWORD_RESET_MINUTES)
    return notifications.send_password_reset(user, token)


class MailFlowHandler(AuthBaseHandler):
    """Base de los flujos por mail: sin mail configurado no existen."""

    def prepare(self):
        if not config.MAIL_ENABLED:
            self.write_error_json(404, "El envío de mails no está configurado en este servidor.")
            self.finish()

    async def lookup_account(self, identifier: str):
        """Cuenta (no invitado) por usuario o email, o None."""
        identifier = (identifier or "").strip()[:254]
        if not identifier:
            return None
        user = await self.run_blocking(self.db.get_user_by_username, identifier)
        if not user:
            user = await self.run_blocking(self.db.get_user_by_email, identifier)
            if user:
                user = await self.run_blocking(self.db.get_user_by_username, user["username"])
        if not user or user["role"] == "guest":
            return None
        return user

    async def under_link_limit(self, user: dict, purpose: str) -> bool:
        recent = await self.run_blocking(self.db.count_recent_email_tokens, user["id"], purpose, 60)
        return recent < EMAIL_LINKS_PER_HOUR


# Respuesta única de los pedidos de enlace: no revela si la cuenta existe.
GENERIC_LINK_MESSAGE = ("Si los datos corresponden a una cuenta, en unos minutos te llega un mail "
                        "con el enlace. Revisá también la carpeta de spam.")


class ResendVerificationHandler(MailFlowHandler):
    async def post(self):
        data = self.json_body()
        if not await self.check_turnstile(data):
            return
        user = await self.lookup_account(self.body_str(data, "identifier"))
        if (user and not user["email_verified"] and await self.under_link_limit(user, "verify")):
            await self.run_blocking(send_verification_link, self.db, user)
            self.audit("auth.resend_verification", user["username"], actor=user)
        self.write({"status": "ok", "message": GENERIC_LINK_MESSAGE})


class VerifyEmailHandler(MailFlowHandler):
    async def post(self):
        token = self.body_str(self.json_body(), "token").strip()
        user_id = await self.run_blocking(self.db.consume_email_token, token, "verify")
        if not user_id:
            self.write_error_json(400, "El enlace no es válido o ya venció. Pedí otro desde "
                                       "Iniciar sesión.")
            return
        await self.run_blocking(self.db.set_email_verified, user_id, True)
        user = await self.run_blocking(self.db.get_user_by_id, user_id)
        self.audit("auth.verify_email", user["username"], actor=user)
        self.write({"status": "ok", "message": "¡Listo! Tu email quedó confirmado. Ya podés ingresar.",
                    "username": user["username"]})


class ForgotPasswordHandler(MailFlowHandler):
    async def post(self):
        data = self.json_body()
        if not await self.check_turnstile(data):
            return
        user = await self.lookup_account(self.body_str(data, "identifier"))
        if user and await self.under_link_limit(user, "reset"):
            # Una cuenta bloqueada no recibe enlaces (no podría ingresar igual).
            blocked = await self.run_blocking(self.db.find_active_block, user["id"], "", "")
            if not blocked:
                await self.run_blocking(send_reset_link, self.db, user)
                self.audit("auth.forgot_password", user["username"], actor=user)
        self.write({"status": "ok", "message": GENERIC_LINK_MESSAGE})


class ResetPasswordHandler(MailFlowHandler):
    async def get(self):
        # Valida el enlace antes de mostrar el formulario (no lo consume).
        user_id = await self.run_blocking(
            self.db.peek_email_token, self.get_argument("token", "").strip(), "reset"
        )
        if not user_id:
            self.write_error_json(400, "El enlace no es válido o ya venció. Pedí otro.")
            return
        user = await self.run_blocking(self.db.get_user_by_id, user_id)
        self.write({"status": "ok", "username": user["username"]})

    async def post(self):
        data = self.json_body()
        token = self.body_str(data, "token").strip()
        new_password = self.body_str(data, "new_password")
        user_id = await self.run_blocking(self.db.peek_email_token, token, "reset")
        if not user_id:
            self.write_error_json(400, "El enlace no es válido o ya venció. Pedí otro.")
            return
        user = await self.run_blocking(self.db.get_user_by_id, user_id)
        error = validate_password_strength(new_password, user["username"], user["email"])
        if error:
            self.write_error_json(400, error)
            return
        # Se consume recién ahora: si la clave no cumplía la política, el
        # enlace sigue sirviendo para intentar de nuevo.
        if await self.run_blocking(self.db.consume_email_token, token, "reset") != user_id:
            self.write_error_json(400, "El enlace no es válido o ya venció. Pedí otro.")
            return
        await self.run_blocking(self.db.set_user_password, user_id, new_password)
        # Recibir el mail prueba que el email es de la persona.
        await self.run_blocking(self.db.set_email_verified, user_id, True)
        sessions.invalidate_user(user_id)
        self.audit("auth.password_reset", user["username"], actor=user)
        self.write({"status": "ok", "message": "Tu contraseña se cambió. Ya podés ingresar con la nueva.",
                    "username": user["username"]})


class CaptchaChallengeHandler(BaseHandler):
    """Desafío ALTCHA para el widget de los formularios públicos."""

    def get(self):
        self.set_header("Cache-Control", "no-store")
        if config.CAPTCHA_PROVIDER != "altcha":
            self.write_error_json(404, "El captcha ALTCHA no está activo.")
            return
        self.write(captcha.create_challenge())


class AppsHandler(BaseHandler):
    """Catálogo de apps de asado para el lanzador.

    Sin sesión devuelve el catálogo público (para mostrar qué apps hay y
    cuáles admiten invitados); con sesión, marca las habilitadas.
    """

    def get(self):
        user = self.current_user
        panels = []
        if not user:
            enabled, is_admin = [], False
        elif user.get("role") == "guest":
            enabled = [user.get("guest_app", "ide")]
            is_admin = False
        else:
            is_admin = user.get("role") == "admin"
            enabled = self.db.list_user_apps(user["id"])
            # Paneles de apps que ve sin ser admin de asado.
            if not is_admin:
                panels = app_activity.visible_panels(self.db, user)
        # "Mis cursos" solo se muestra a estudiantes y docentes con algún curso.
        has_courses = bool(user and user.get("role") in ("student", "teacher")
                           and self.db.user_has_courses(user["id"]))
        self.set_header("Cache-Control", "no-store")
        self.write({"status": "ok", "apps": public_catalog(enabled, is_admin, panels), "is_admin": is_admin,
                    "has_courses": has_courses})


# Intentos fallidos de códigos de acceso por cuenta antes de esperar.
REDEEM_MAX_FAILURES = 10
REDEEM_WINDOW_SECONDS = 15 * 60


class RedeemAppCodeHandler(BaseHandler):
    """Campo único de códigos: la persona ingresa el código que le dieron y
    asado decide qué es. Un código de app la habilita en la cuenta; si no
    existe como código de app y quien lo ingresa es estudiante, se prueba como
    código de curso y lo suma al curso. Los dos tipos no pueden repetirse."""

    async def post(self):
        user = self.require_user()
        if not user:
            return
        if user.get("role") == "guest":
            self.write_error_json(403, "Para agregar aplicaciones necesitás una cuenta de asado.")
            return
        key = f"appcode:{user['id']}"
        if ratelimit.failures(key) >= REDEEM_MAX_FAILURES:
            self.write_error_json(429, "Demasiados códigos incorrectos. Esperá unos minutos y volvé a intentar.")
            return
        code = self.body_str(self.json_body(), "code").strip()
        try:
            result = await self.run_blocking(self.db.redeem_app_access_code, user["id"], code)
        except RedeemError as exc:
            if exc.not_found and user.get("role") == "student":
                await self._redeem_course(user, code, key)
                return
            ratelimit.add_failure(key, REDEEM_WINDOW_SECONDS)
            self.write_error_json(400, str(exc))
            return
        app = APPS[result["app"]]
        if not result["already"]:
            self.audit("app_code.redeem", code.upper(), {"app": result["app"]})
        self.write({
            "status": "ok",
            "app": {"id": result["app"], "name": app["name"], "path": app["path"]},
            "already": result["already"],
            "kind": "app",
            "message": (f"Ya tenías {app['name']} habilitado." if result["already"]
                        else f"Listo: {app['name']} quedó habilitado en tu cuenta."),
        })

    async def _redeem_course(self, user, code, key):
        try:
            result = await self.run_blocking(self.db.redeem_course_code, user["id"], code)
        except CourseCodeError as exc:
            ratelimit.add_failure(key, REDEEM_WINDOW_SECONDS)
            self.write_error_json(400, str(exc))
            return
        course = result["course"]
        if not result["already"]:
            self.audit("course_code.redeem", code.upper(), {"course_id": course["id"]})
        self.write({
            "status": "ok",
            "kind": "course",
            "course": course,
            "already": result["already"],
            "message": (f"Ya estabas en {course['name']}." if result["already"]
                        else f"Listo: te sumaste a {course['name']}. Lo ves en \"Mis cursos\"."),
        })

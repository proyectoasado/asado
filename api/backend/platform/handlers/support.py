"""
Soporte y bloqueos.

- ``POST /api/support``: formulario público (con captcha y límite por IP).
  Sirve para pedir que se revise un bloqueo y para cualquier otra consulta.
- ``/api/admin/support``: tickets en el panel; responder por mail y marcar
  resuelto o reabrir.
- ``/api/admin/blocks``: bloquear usuarios, IPs o dispositivos de invitados
  y levantar bloqueos.
"""

import datetime
import ipaddress
import re

from backend import clock, config, notifications
from backend.database.blocks import BLOCK_KINDS
from backend.database.support import TICKET_CATEGORIES, TICKET_STATUSES
from backend.platform.handlers.admin import AdminBaseHandler, describe_user_agent
from backend.platform.handlers.auth import EMAIL_RE, AuthBaseHandler
from backend.platform.handlers.base import parse_int
from backend.sessions import sessions

MAX_MESSAGE_CHARS = 5000
MAX_REPLY_CHARS = 10000


class SupportTicketHandler(AuthBaseHandler):
    """Formulario público de soporte."""

    async def post(self):
        data = self.json_body()
        category = self.body_str(data, "category").strip().lower()
        name = self.body_str(data, "name").strip()
        email = self.body_str(data, "email").strip().lower()
        subject = self.body_str(data, "subject").strip()
        message = self.body_str(data, "message").strip()
        device_id = self.body_str(data, "device_id").strip()[:128]
        account_hint = self.body_str(data, "account").strip()[:128]
        ip = self.get_client_ip()

        if category not in TICKET_CATEGORIES:
            self.write_error_json(400, "Elegí el tipo de consulta.")
            return
        if not name or not email or not subject or not message:
            self.write_error_json(400, "Completá nombre, email, asunto y mensaje.")
            return
        if len(email) > 254 or not EMAIL_RE.match(email):
            self.write_error_json(400, "El correo electrónico no es válido.")
            return
        if len(name) > 128 or len(subject) > 200:
            self.write_error_json(400, "El nombre o el asunto son demasiado largos.")
            return
        if len(message) > MAX_MESSAGE_CHARS:
            self.write_error_json(400, f"El mensaje no puede superar los {MAX_MESSAGE_CHARS} caracteres.")
            return

        recent = await self.run_blocking(self.db.count_recent_tickets_from_ip, ip, 60)
        if recent >= config.SUPPORT_MAX_TICKETS_PER_HOUR:
            self.write_error_json(429, "Recibimos varias consultas desde tu conexión en la última "
                                       "hora. Esperá un rato antes de enviar otra.")
            return

        if not await self.check_turnstile(data):
            return

        # Si tiene sesión, el ticket queda asociado a su usuario. Sin sesión
        # también se acepta: es la vía para quien quedó bloqueado.
        user = self.current_user
        ticket = await self.run_blocking(
            self.db.create_ticket, category, name, email, subject, message,
            user, ip, self.get_user_agent(), device_id or (user or {}).get("device_id"),
            account_hint,
        )
        self.audit("support.create", f"#{ticket['id']}", {"category": category},
                   actor=user or {"username": "(anónimo)"})
        if config.MAIL_ENABLED:
            await self.run_blocking(notifications.send_ticket_received, ticket)
            await self.run_blocking(notifications.send_ticket_notice, ticket)
        self.write({
            "status": "ok",
            "ticket_id": ticket["id"],
            "message": (
                f"Recibimos tu consulta (ticket #{ticket['id']}). Te vamos a responder a {email}."
            ),
        })


class MySupportTicketsHandler(AuthBaseHandler):
    """App Soporte: las consultas del usuario y sus respuestas."""

    def get(self):
        user = self.require_user()
        if not user:
            return
        if not self.db.user_has_app(user, "soporte"):
            self.write_error_json(403, "No tenés habilitada la app Soporte.", app_disabled=True)
            return
        self.write({"status": "ok", "tickets": self.db.list_tickets_for_user(user["id"])})


# --------------------------------------------------------------------
# Panel de administración: tickets
# --------------------------------------------------------------------
class AdminSupportHandler(AdminBaseHandler):
    def get(self):
        status = self.get_argument("status", "").strip()
        category = self.get_argument("category", "").strip()
        result = self.db.list_tickets(
            status=status if status in TICKET_STATUSES else "",
            category=category if category in TICKET_CATEGORIES else "",
            q=self.get_argument("q", ""),
            date_from=self.get_argument("from", ""),
            date_to=self.get_argument("to", ""),
            page=self.get_argument("page", "1"),
            page_size=self.get_argument("page_size", "25"),
        )
        self.write({"status": "ok", "open_count": self.db.count_open_tickets(),
                    "mail_enabled": config.MAIL_ENABLED, **result})


class AdminSupportTicketHandler(AdminBaseHandler):
    def _ticket_or_404(self, ticket_id):
        ticket = self.db.get_ticket(int(ticket_id))
        if not ticket:
            self.write_error_json(404, "Ticket inexistente.")
        return ticket

    def get(self, ticket_id):
        ticket = self._ticket_or_404(ticket_id)
        if not ticket:
            return
        ticket["user_agent_desc"] = describe_user_agent(ticket["user_agent"])
        # Cuenta indicada en el formulario (quien está bloqueado no tiene
        # sesión): se busca para mostrarla y revisar su bloqueo.
        hint_user = None
        if ticket["account_hint"]:
            found = self.db.get_user_by_username(ticket["account_hint"])
            if found and found["role"] != "guest":
                hint_user = {"id": found["id"], "username": found["username"], "role": found["role"]}
        ticket["hint_user"] = hint_user
        # Contexto para decidir: bloqueo activo que alcanza a la persona.
        account_id = ticket["user_id"] or (hint_user or {}).get("id")
        ticket["active_block"] = self.db.find_active_block(
            account_id, ticket["ip"], ticket["device_id"] or ""
        )
        self.write({"status": "ok", "ticket": ticket, "mail_enabled": config.MAIL_ENABLED})

    async def post(self, ticket_id):
        """Responder. Con mail configurado la API lo envía; si no, el
        administrador lo manda desde su correo (mailto) y acá se registra
        con manual=true."""
        admin = self.current_user
        ticket = self._ticket_or_404(ticket_id)
        if not ticket:
            return
        data = self.json_body()
        message = self.body_str(data, "message").strip()
        manual = bool(data.get("manual"))
        resolve = bool(data.get("resolve"))
        if not message:
            self.write_error_json(400, "Escribí la respuesta.")
            return
        if len(message) > MAX_REPLY_CHARS:
            self.write_error_json(400, "La respuesta es demasiado larga.")
            return
        if not manual and not config.MAIL_ENABLED:
            self.write_error_json(400, "El envío de mails no está configurado: respondé desde tu "
                                       "correo y registrá la respuesta como enviada a mano.")
            return

        if manual:
            delivery = "manual"
        else:
            sent = await self.run_blocking(notifications.send_ticket_reply, ticket, message)
            delivery = "sent" if sent else "failed"
        await self.run_blocking(self.db.add_ticket_reply, ticket["id"], admin, message, delivery)
        if resolve and delivery != "failed":
            await self.run_blocking(self.db.set_ticket_status, ticket["id"], "resuelto", admin)
        self.audit("support.reply", f"#{ticket['id']}", {"envio": delivery, "resuelto": resolve})
        if delivery == "failed":
            self.write_error_json(502, "No se pudo enviar el mail. La respuesta quedó guardada como "
                                       "no enviada; probá de nuevo o respondé desde tu correo.")
            return
        self.write({"status": "ok", "ticket": self.db.get_ticket(ticket["id"])})

    def put(self, ticket_id):
        """Cambiar el estado: resuelto o abierto."""
        ticket = self._ticket_or_404(ticket_id)
        if not ticket:
            return
        status = self.body_str(self.json_body(), "status").strip()
        if status not in TICKET_STATUSES:
            self.write_error_json(400, "Estado inválido.")
            return
        self.db.set_ticket_status(ticket["id"], status, self.current_user)
        self.audit("support.resolve" if status == "resuelto" else "support.reopen", f"#{ticket['id']}")
        self.write({"status": "ok", "ticket": self.db.get_ticket(ticket["id"])})


# --------------------------------------------------------------------
# Panel de administración: bloqueos
# --------------------------------------------------------------------
_DEVICE_RE = re.compile(r"^[A-Za-z0-9_.:-]{4,128}$")


def parse_expires(raw: str):
    """'' → None (indefinido); 'AAAA-MM-DDTHH:MM' → datetime futuro."""
    raw = (raw or "").strip()
    if not raw:
        return None, None
    try:
        value = clock.local(datetime.datetime.fromisoformat(raw[:19]))
    except ValueError:
        return None, "La fecha de vencimiento no es válida."
    if value <= clock.now():
        return None, "La fecha de vencimiento tiene que ser futura."
    return value, None


class AdminBlocksHandler(AdminBaseHandler):
    def get(self):
        status = self.get_argument("status", "active").strip()
        kind = self.get_argument("kind", "").strip()
        result = self.db.list_blocks(
            status=status if status in ("active", "inactive", "all") else "active",
            kind=kind if kind in BLOCK_KINDS else "",
            q=self.get_argument("q", ""),
            page=self.get_argument("page", "1"),
            page_size=self.get_argument("page_size", "25"),
        )
        self.write({"status": "ok", **result})

    def post(self):
        admin = self.current_user
        data = self.json_body()
        kind = self.body_str(data, "kind").strip()
        value = self.body_str(data, "value").strip()
        reason = self.body_str(data, "reason").strip()[:500]
        expires_at, error = parse_expires(self.body_str(data, "expires_at"))
        if error:
            self.write_error_json(400, error)
            return
        if kind not in BLOCK_KINDS or not value:
            self.write_error_json(400, "Indicá qué bloquear: usuario, IP o dispositivo.")
            return

        label = ""
        sessions_closed = 0
        if kind == "user":
            # Se acepta el username, el email o el id.
            target = (self.db.get_user_by_id(int(value)) if value.isdigit()
                      else self.db.get_user_by_username(value))
            if not target:
                self.write_error_json(404, "No existe ese usuario.")
                return
            if target["id"] == admin["id"]:
                self.write_error_json(400, "No podés bloquearte a vos mismo.")
                return
            if target["role"] == "admin":
                self.write_error_json(400, "No se puede bloquear a un administrador. "
                                           "Quitale el rol primero.")
                return
            value, label = str(target["id"]), target["username"]
        elif kind == "ip":
            try:
                value = str(ipaddress.ip_address(value))
            except ValueError:
                self.write_error_json(400, "La dirección IP no es válida.")
                return
            if value == self.get_client_ip():
                self.write_error_json(400, "Esa es tu propia IP: no la podés bloquear.")
                return
        else:
            if not _DEVICE_RE.match(value):
                self.write_error_json(400, "El identificador de dispositivo no es válido.")
                return

        if self.db.find_active_block(
            int(value) if kind == "user" else None,
            value if kind == "ip" else "",
            value if kind == "device" else "",
        ):
            self.write_error_json(400, "Ya hay un bloqueo activo para eso.")
            return

        block = self.db.create_block(kind, value, label, reason, expires_at, admin)
        # Las sesiones abiertas se cierran en el momento. Un bloqueo por IP
        # se aplica a los próximos ingresos.
        if kind == "user":
            sessions_closed = sessions.invalidate_user(int(value))
        elif kind == "device":
            for guest_id in self.db.guest_user_ids_for_device(value):
                sessions_closed += sessions.invalidate_user(guest_id)
        self.audit("block.create", label or value,
                   {"kind": kind, "reason": reason, "expires_at": expires_at,
                    "sesiones_cerradas": sessions_closed})
        self.write({"status": "ok", "block": block, "sessions_closed": sessions_closed})

    def delete(self):
        block_id = parse_int(self.get_argument("id", ""))
        if block_id is None:
            self.write_error_json(400, "Bloqueo inválido.")
            return
        block = self.db.revoke_block(block_id, self.current_user)
        if not block:
            self.write_error_json(404, "El bloqueo no existe o ya estaba levantado.")
            return
        self.audit("block.revoke", block["label"] or block["value"], {"kind": block["kind"]})
        self.write({"status": "ok", "block": block})

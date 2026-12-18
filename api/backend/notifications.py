"""
Notificaciones por mail (SMTP).

Todo es opcional: si ``config.MAIL_ENABLED`` es falso (falta SMTP_HOST,
MAIL_FROM o PUBLIC_BASE_URL) ninguna función intenta enviar y ``send``
devuelve False. Los llamadores deciden qué hacer sin mail (por ejemplo, el
registro no exige verificar el email).

Los envíos son bloqueantes (smtplib): desde Tornado se llaman con
``run_blocking``. Un error de envío nunca lanza excepción hacia el handler:
se registra y se devuelve False.

Para las pruebas, ``set_transport`` reemplaza el envío real por una función
que recibe el mensaje ya armado.
"""

import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid
from typing import Callable, Optional

from backend import config

_transport: Optional[Callable[[EmailMessage], None]] = None


def set_transport(func: Optional[Callable[[EmailMessage], None]]) -> None:
    """Reemplaza el envío SMTP (pruebas). None vuelve al SMTP real."""
    global _transport
    _transport = func


def enabled() -> bool:
    return config.MAIL_ENABLED


def public_url(path: str) -> str:
    """URL absoluta del IDE para un enlace dentro de un mail."""
    return f"{config.PUBLIC_BASE_URL}/{path.lstrip('/')}"


def _smtp_send(message: EmailMessage) -> None:
    timeout = config.SMTP_TIMEOUT_SECONDS
    if config.SMTP_SECURITY == "ssl":
        server = smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, timeout=timeout,
                                  context=ssl.create_default_context())
    else:
        server = smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=timeout)
    with server:
        if config.SMTP_SECURITY == "starttls":
            server.starttls(context=ssl.create_default_context())
        if config.SMTP_USER:
            server.login(config.SMTP_USER, config.SMTP_PASSWORD)
        server.send_message(message)


def send(to: str, subject: str, body: str, reply_to: str = "") -> bool:
    """Envía un mail de texto plano. Devuelve True si se envió."""
    if not enabled() or not to:
        return False
    message = EmailMessage()
    message["From"] = formataddr((config.MAIL_FROM_NAME, config.MAIL_FROM))
    message["To"] = to
    message["Subject"] = subject
    message["Message-ID"] = make_msgid(domain=config.MAIL_FROM.split("@")[-1] or None)
    if reply_to:
        message["Reply-To"] = reply_to
    message.set_content(body + _FOOTER)
    try:
        (_transport or _smtp_send)(message)
        return True
    except Exception as exc:
        # El detalle queda en el log del servidor; nunca se muestra al usuario.
        print(f"[mail] No se pudo enviar \"{subject}\" a {to}: {exc}")
        return False


_FOOTER = (
    "\n\n--\n"
    "IDE Online C23 · asado (Ambiente de Software para Aprender a Desarrollar Online)\n"
    "Este mensaje se envió automáticamente; si no esperabas recibirlo, podés ignorarlo.\n"
)


# --------------------------------------------------------------------
# Mensajes
# --------------------------------------------------------------------
def send_verification(user: dict, token: str) -> bool:
    link = public_url(f"verificar?token={token}")
    return send(
        user["email"],
        "Confirmá tu email — IDE Online C23",
        f"Hola {user['username']}:\n\n"
        "Para activar tu cuenta del IDE Online C23 confirmá tu email con este enlace:\n\n"
        f"{link}\n\n"
        f"El enlace vence en {config.EMAIL_VERIFY_HOURS} horas. Si vence, podés pedir otro "
        "desde la pantalla de inicio de sesión.",
    )


def send_password_reset(user: dict, token: str) -> bool:
    link = public_url(f"restablecer?token={token}")
    return send(
        user["email"],
        "Restablecer tu contraseña — IDE Online C23",
        f"Hola {user['username']}:\n\n"
        "Recibimos un pedido para restablecer la contraseña de tu cuenta. Para elegir una "
        "nueva, entrá a este enlace:\n\n"
        f"{link}\n\n"
        f"El enlace vence en {config.PASSWORD_RESET_MINUTES} minutos y sirve una sola vez. "
        "Si no lo pediste vos, ignorá este mensaje: tu contraseña no cambia.",
    )


def send_ticket_received(ticket: dict) -> bool:
    return send(
        ticket["email"],
        f"Recibimos tu consulta #{ticket['id']} — IDE Online C23",
        f"Hola {ticket['name']}:\n\n"
        f"Recibimos tu consulta \"{ticket['subject']}\" (ticket #{ticket['id']}). "
        "Te vamos a responder a este email.\n\n"
        "Tu mensaje:\n"
        f"{_quote(ticket['message'])}",
    )


def send_ticket_notice(ticket: dict) -> bool:
    """Aviso al equipo de soporte (SUPPORT_NOTIFY_EMAIL) de un ticket nuevo."""
    if not config.SUPPORT_NOTIFY_EMAIL:
        return False
    return send(
        config.SUPPORT_NOTIFY_EMAIL,
        f"Nuevo ticket #{ticket['id']}: {ticket['subject']}",
        f"Categoría: {ticket['category']}\n"
        f"De: {ticket['name']} <{ticket['email']}>"
        + (f" (usuario {ticket['username']})" if ticket.get("username") else "")
        + f"\nIP: {ticket.get('ip', '')}\n\n"
        f"{ticket['message']}\n\n"
        f"Respondelo desde el panel: {public_url('admin?seccion=support')}",
        reply_to=ticket["email"],
    )


def send_ticket_reply(ticket: dict, message: str) -> bool:
    return send(
        ticket["email"],
        f"Re: {ticket['subject']} (ticket #{ticket['id']}) — IDE Online C23",
        f"Hola {ticket['name']}:\n\n"
        f"{message}\n\n"
        "Tu consulta original:\n"
        f"{_quote(ticket['message'])}",
        reply_to=config.SUPPORT_NOTIFY_EMAIL,
    )


def _quote(text: str) -> str:
    return "\n".join("> " + line for line in (text or "").splitlines())

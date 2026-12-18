"""
Base de los handlers HTTP del IDE Online C23.

Además de lo común (``BaseHandler``), verifica que la cuenta tenga la app
habilitada (``user_apps``). Los invitados entran siempre (el IDE admite
invitados) y los administradores también. Sin sesión, cada handler responde
401 como siempre.
"""

from backend.platform.handlers.base import BaseHandler

APP_ID = "ide"
APP_DISABLED_MESSAGE = ("No tenés habilitada la app IDE Online C23. "
                        "Pedíselo a un administrador de asado.")


class IdeHandler(BaseHandler):
    def prepare(self):
        user = self.current_user
        if user and not self.db.user_has_app(user, APP_ID):
            self.write_error_json(403, APP_DISABLED_MESSAGE, app_disabled=True)
            self.finish()

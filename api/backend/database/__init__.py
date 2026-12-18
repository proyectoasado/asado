"""
Capa de persistencia (PostgreSQL).

La clase ``Database`` combina los módulos especializados:

- ``core``: conexión, transacciones, esquema y usuarios iniciales.
- ``users``: usuarios, roles, contraseñas e historial de inicios de sesión.
- ``courses``: cursos de la plataforma, sus integrantes y sus códigos.
- ``files``: árbol de archivos y archivos compartidos con docentes.
- ``registration_codes``: códigos exigidos para registrarse.
- ``access_codes``: códigos de acceso y de invitado de cada app.
- ``guest`` (IDE): ingreso de invitados por dispositivo y sus ejecuciones.
- ``logs``: bitácoras de ejecuciones, acciones, inicios de sesión y claves.
- ``blocks``: bloqueos de acceso por usuario, IP o dispositivo.
- ``support``: tickets del formulario de soporte y sus respuestas.
- ``email_tokens``: enlaces por mail (verificar email, restablecer clave).
"""

from backend.database.access_codes import AccessCodesMixin
from backend.database.app_admin import AppAdminMixin
from backend.database.blocks import BlocksMixin
from backend.database.core import DatabaseBusy, DatabaseCore
from backend.database.courses import CoursesMixin
from backend.database.email_tokens import EmailTokensMixin
from backend.apps.ide.database.files import FilesMixin
from backend.apps.ide.database.guest import GuestMixin
from backend.database.logs import LogsMixin
from backend.database.registration_codes import RegistrationCodesMixin
from backend.database.platform import PlatformMixin
from backend.database.support import SupportMixin
from backend.database.users import DEFAULT_ROLE, VALID_ROLES, UsersMixin


class Database(UsersMixin, CoursesMixin, FilesMixin, RegistrationCodesMixin, GuestMixin,
               LogsMixin, BlocksMixin, SupportMixin, EmailTokensMixin, PlatformMixin,
               AccessCodesMixin, AppAdminMixin,
               DatabaseCore):
    """Fachada única de acceso a datos."""


__all__ = ["Database", "DatabaseBusy", "VALID_ROLES", "DEFAULT_ROLE"]

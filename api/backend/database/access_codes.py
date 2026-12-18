"""
Códigos de la plataforma asado por aplicación:

- **Códigos de acceso** (``app_access_codes``): habilitan una app en una
  cuenta ya creada (por ejemplo, uno por materia). Ninguna app nace
  habilitada: o se canjea un código, o la habilita la administración.
- **Códigos de invitado** (``guest_codes``): permiten usar una app sin cuenta,
  una vez por dispositivo y hasta un cupo de dispositivos. El ingreso con el
  código, el reingreso y sus ejecuciones están en ``apps/ide/database/guest``.
"""

import datetime
from typing import Dict, List, Optional

from backend import clock
from backend.platform.apps import APPS


class RedeemError(ValueError):
    """El código no habilita ninguna app (mensaje para la persona usuaria)."""

    def __init__(self, message: str, not_found: bool = False):
        super().__init__(message)
        # El código no existe (no es que venció o se agotó): el canje único
        # prueba entonces con el otro tipo de código.
        self.not_found = not_found


class AccessCodesMixin:
    # ----------------------------------------------------------------
    # Códigos de acceso a una app
    # ----------------------------------------------------------------
    def list_app_access_codes(self, app: str = "") -> List[Dict]:
        sql = ("SELECT id, app, code, description, active, expires_at, max_uses, uses, created_at, created_by "
               "FROM app_access_codes")
        params: tuple = ()
        if app:
            sql += " WHERE app = %s"
            params = (app,)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(sql + " ORDER BY created_at DESC, id DESC", params)
            rows = cur.fetchall()
        return [
            {
                "id": r[0], "app": r[1], "code": r[2], "description": r[3], "active": bool(r[4]),
                "expires_at": str(r[5]) if r[5] is not None else None,
                "max_uses": r[6], "uses": r[7], "created_at": str(r[8]), "created_by": r[9],
            }
            for r in rows
        ]

    def create_app_access_code(self, app: str, code: str, description: str = "",
                               expires_at: Optional[str] = None, max_uses: Optional[int] = None,
                               created_by: Optional[str] = None) -> bool:
        """Crea un código (se guarda en mayúsculas). False si ya existe, también
        como código de curso: se ingresan en el mismo campo."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT 1 FROM course_codes WHERE code = %s", (code.strip().upper(),))
            if cur.fetchone():
                return False
            cur.execute(
                "INSERT INTO app_access_codes (app, code, description, expires_at, max_uses, created_by) "
                "VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (code) DO NOTHING",
                (app, code.strip().upper(), (description or "")[:256], expires_at, max_uses, created_by),
            )
            return cur.rowcount > 0

    def set_app_access_code_active(self, code_id: int, active: bool) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("UPDATE app_access_codes SET active = %s WHERE id = %s RETURNING app, code",
                        (bool(active), code_id))
            row = cur.fetchone()
        return {"app": row[0], "code": row[1]} if row else None

    def redeem_app_access_code(self, user_id: int, code: str) -> Dict:
        """Habilita en la cuenta la app del código y suma un uso.

        Devuelve ``{"app": ..., "already": bool}``. Si la cuenta ya tenía la
        app no se consume el código. Si un administrador se la había quitado,
        el código no la vuelve a habilitar. Lanza ``RedeemError`` si el código
        no existe o no está vigente.
        """
        norm = (code or "").strip().upper()
        if not norm or len(norm) > 64:
            raise RedeemError("El código no es válido.")
        with self.connection() as conn:
            cur = conn.cursor()
            # FOR UPDATE: dos canjes simultáneos no pueden superar el cupo.
            cur.execute(
                "SELECT id, app, active, expires_at, max_uses, uses FROM app_access_codes "
                "WHERE code = %s FOR UPDATE",
                (norm,),
            )
            row = cur.fetchone()
            if not row or row[1] not in APPS:
                raise RedeemError("El código no es válido.", not_found=True)
            code_id, app, active, expires_at, max_uses, uses = row
            if not active:
                raise RedeemError("Este código ya no está activo.")
            if expires_at is not None and expires_at <= clock.now():
                raise RedeemError("Este código venció.")
            cur.execute("SELECT enabled FROM user_apps WHERE user_id = %s AND app = %s", (user_id, app))
            current = cur.fetchone()
            if current and current[0]:
                return {"app": app, "already": True}
            if current and not current[0]:
                raise RedeemError(
                    "La administración quitó esta aplicación de tu cuenta. Si creés que es un error, "
                    "escribinos desde Soporte."
                )
            if max_uses is not None and uses >= max_uses:
                raise RedeemError("Este código alcanzó su límite de usos.")
            cur.execute(
                "INSERT INTO user_apps (user_id, app, access_code_id) VALUES (%s, %s, %s)",
                (user_id, app, code_id),
            )
            cur.execute("UPDATE app_access_codes SET uses = uses + 1 WHERE id = %s", (code_id,))
            return {"app": app, "already": False}

    # ----------------------------------------------------------------
    # Códigos de invitado (de cada app)
    # ----------------------------------------------------------------
    def list_guest_codes(self) -> List[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT id, code, description, active, expires_at, max_uses, used_count, created_at, app "
                "FROM guest_codes ORDER BY created_at DESC"
            )
            rows = cur.fetchall()
        return [
            {
                "id": r[0], "code": r[1], "description": r[2] or "", "active": bool(r[3]),
                "expires_at": str(r[4]) if r[4] else None, "max_uses": r[5], "used_count": r[6],
                "created_at": str(r[7]), "app": r[8],
            }
            for r in rows
        ]

    def create_guest_code(self, code: str, max_uses: int = 100, description: str = "",
                          expires_at: Optional[str] = None, app: str = "ide") -> int:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "INSERT INTO guest_codes (code, description, max_uses, expires_at, app) "
                "VALUES (%s, %s, %s, %s, %s) RETURNING id",
                (code.strip().upper(), description.strip(), max(1, int(max_uses)), expires_at, app),
            )
            return cur.fetchone()[0]

    def delete_guest_code(self, code_id: int) -> bool:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("DELETE FROM guest_codes WHERE id = %s", (code_id,))
            return cur.rowcount > 0

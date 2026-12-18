"""
Enlaces de un solo uso enviados por mail: verificar el email de una cuenta
nueva y restablecer la contraseña.

El token viaja solo en el mail; en la base se guarda su SHA-256, así una
copia de la base no permite usar enlaces pendientes.
"""

import hashlib
import secrets
from typing import Dict, Optional

TOKEN_PURPOSES = ("verify", "reset")


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class EmailTokensMixin:
    def create_email_token(self, user_id: int, purpose: str, minutes: int) -> str:
        """Crea un token nuevo e invalida los anteriores del mismo tipo."""
        token = secrets.token_urlsafe(32)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "UPDATE email_tokens SET used_at = LOCALTIMESTAMP "
                "WHERE user_id = %s AND purpose = %s AND used_at IS NULL",
                (user_id, purpose),
            )
            cur.execute(
                "INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at) "
                "VALUES (%s, %s, %s, LOCALTIMESTAMP + make_interval(mins => %s))",
                (user_id, purpose, _hash(token), int(minutes)),
            )
        return token

    def consume_email_token(self, token: str, purpose: str) -> Optional[int]:
        """Marca el token como usado y devuelve el id del usuario, o None si
        no existe, ya se usó o venció. El UPDATE es atómico: dos pedidos con
        el mismo token no pueden usarlo los dos."""
        if not token or len(token) > 128:
            return None
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "UPDATE email_tokens SET used_at = LOCALTIMESTAMP "
                "WHERE token_hash = %s AND purpose = %s AND used_at IS NULL "
                "AND expires_at > LOCALTIMESTAMP RETURNING user_id",
                (_hash(token), purpose),
            )
            row = cur.fetchone()
        return row[0] if row else None

    def peek_email_token(self, token: str, purpose: str) -> Optional[int]:
        """Igual que consume_email_token pero sin usarlo (para validar el
        enlace antes de mostrar el formulario)."""
        if not token or len(token) > 128:
            return None
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT user_id FROM email_tokens WHERE token_hash = %s AND purpose = %s "
                "AND used_at IS NULL AND expires_at > LOCALTIMESTAMP",
                (_hash(token), purpose),
            )
            row = cur.fetchone()
        return row[0] if row else None

    def count_recent_email_tokens(self, user_id: int, purpose: str, minutes: int = 60) -> int:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT COUNT(*) FROM email_tokens WHERE user_id = %s AND purpose = %s "
                "AND created_at > LOCALTIMESTAMP - make_interval(mins => %s)",
                (user_id, purpose, int(minutes)),
            )
            return cur.fetchone()[0]

    def set_email_verified(self, user_id: int, verified: bool = True) -> None:
        with self.connection() as conn:
            conn.cursor().execute(
                "UPDATE users SET email_verified = %s WHERE id = %s", (verified, user_id)
            )

    def user_account_state(self, user_id: int) -> Dict:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT email_verified FROM users WHERE id = %s", (user_id,))
            row = cur.fetchone()
        return {"email_verified": bool(row[0]) if row else True}

"""
Códigos de registro: el alta de cuentas desde la pantalla de login exige un
código vigente (por ejemplo, uno por cursada que el docente comparte en clase).
"""

from typing import Dict, List, Optional

MAX_CODE_LENGTH = 64
MIN_CODE_LENGTH = 6


def registration_code_error(code: str) -> Optional[str]:
    """Devuelve un mensaje si el código no es aceptable, o None si es válido.

    Largo mínimo para que no sea trivial de adivinar, máximo de la columna y
    sin espacios (se pega fácil desde el aula). La usan la API y manage.py.
    """
    if (len(code) < MIN_CODE_LENGTH or len(code) > MAX_CODE_LENGTH
            or any(ch.isspace() for ch in code)):
        return (f"El código debe tener entre {MIN_CODE_LENGTH} y {MAX_CODE_LENGTH} "
                f"caracteres, sin espacios.")
    return None


class RegistrationCodesMixin:
    @staticmethod
    def _consume_registration_code(cur, code: str) -> Optional[int]:
        """Valida el código y suma un uso. Debe llamarse dentro de una
        transacción; devuelve el id del código o None si no es válido."""
        code = (code or "").strip()
        if not code or len(code) > MAX_CODE_LENGTH:
            return None
        cur.execute(
            """
            SELECT id FROM registration_codes
            WHERE code = %s
              AND active
              AND (expires_at IS NULL OR expires_at > LOCALTIMESTAMP)
              AND (max_uses IS NULL OR uses < max_uses)
            FOR UPDATE
            """,
            (code,),
        )
        row = cur.fetchone()
        if not row:
            return None
        # FOR UPDATE bloquea la fila hasta el commit: dos registros
        # simultáneos con el mismo código no pueden leer el mismo "uses" y
        # superar el cupo.
        cur.execute("UPDATE registration_codes SET uses = uses + 1 WHERE id = %s", (row[0],))
        return row[0]

    def list_registration_codes(self) -> List[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT id, code, description, active, expires_at, max_uses, uses, created_at
                FROM registration_codes ORDER BY created_at DESC, id DESC
                """
            )
            rows = cur.fetchall()
        return [
            {
                "id": r[0],
                "code": r[1],
                "description": r[2],
                "active": bool(r[3]),
                "expires_at": str(r[4]) if r[4] is not None else None,
                "max_uses": r[5],
                "uses": r[6],
                "created_at": str(r[7]),
            }
            for r in rows
        ]

    def create_registration_code(self, code: str, description: str = "",
                                 expires_at: Optional[str] = None,
                                 max_uses: Optional[int] = None) -> bool:
        """Crea un código. Devuelve False si ya existe."""
        # max_uses NULL = sin cupo; expires_at NULL = sin vencimiento.
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO registration_codes (code, description, expires_at, max_uses)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (code) DO NOTHING
                """,
                (code, (description or "")[:256], expires_at, max_uses),
            )
            return cur.rowcount > 0

    def set_registration_code_active(self, code: str, active: bool) -> bool:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "UPDATE registration_codes SET active = %s WHERE code = %s",
                (bool(active), code),
            )
            return cur.rowcount > 0

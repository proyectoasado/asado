"""
Gestión de códigos de acceso de invitados, vinculación a dispositivos y telemetría de ejecuciones.
"""

from typing import Dict, List, Optional
import datetime


class GuestMixin:
    # La administración de los códigos (listar, crear, revocar) es de la
    # plataforma: backend/database/access_codes.py.
    def find_guest_claim(self, code: str, device_id: str, app: str = "ide") -> Optional[Dict]:
        """Uso previo de un código en un dispositivo (para volver a entrar).

        Devuelve el código, su estado y el invitado vinculado (user_id es None
        si ya se purgó), o None si el dispositivo nunca usó ese código.
        """
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT c.id, c.code, c.active, c.expires_at, d.id, u.id, c.app "
                "FROM guest_device_claims d "
                "JOIN guest_codes c ON c.id = d.guest_code_id "
                "LEFT JOIN users u ON u.id = d.user_id AND u.role = 'guest' "
                "WHERE c.code = %s AND c.app = %s AND d.device_id = %s "
                "ORDER BY d.id DESC LIMIT 1",
                (code.strip().upper(), app, device_id.strip()[:128]),
            )
            row = cur.fetchone()
        if not row:
            return None
        return {"id": row[0], "code": row[1], "active": bool(row[2]), "expires_at": row[3],
                "claim_id": row[4], "user_id": row[5], "app": row[6]}

    def check_guest_code_usable(self, claim: Dict) -> None:
        """Un código desactivado o vencido tampoco sirve para volver a entrar."""
        if not claim["active"]:
            raise ValueError("Este código de invitado está desactivado.")
        if claim["expires_at"] and claim["expires_at"] < datetime.datetime.now():
            raise ValueError("Este código de invitado ha vencido.")

    def relink_guest_claim(self, claim_id: int, user_id: int) -> None:
        """Asocia el uso del código al invitado nuevo (el anterior se purgó)."""
        with self.connection() as conn:
            conn.cursor().execute(
                "UPDATE guest_device_claims SET user_id = %s WHERE id = %s", (user_id, claim_id)
            )

    def count_guest_executions(self, guest_code: str, device_id: str) -> int:
        """Ejecuciones de un código en un dispositivo, sumando todas sus
        sesiones (también las de invitados ya purgados)."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT COUNT(*) FROM execution_logs "
                "WHERE role = 'guest' AND guest_code = %s AND device_id = %s",
                (guest_code, device_id),
            )
            return cur.fetchone()[0]

    def guest_executions_used(self, user: Dict) -> int:
        """Cupo usado por un invitado: por código y dispositivo (suma todas
        sus sesiones); sin esos datos, por usuario."""
        if user.get("guest_code") and user.get("device_id"):
            return self.count_guest_executions(user["guest_code"], user["device_id"])
        return self.count_user_executions(user["id"])

    def replace_guest_files(self, user_id: int, files: List[Dict]) -> int:
        """Reemplaza los archivos de un invitado recién creado por la copia
        que guardó el navegador. Las entradas ya vienen validadas."""
        with self.connection() as conn:
            conn.cursor().execute("DELETE FROM files WHERE user_id = %s", (user_id,))
        for item in files:
            self.save_file(user_id, item["path"], item["content"], item["is_folder"])
        return len(files)

    def claim_guest_code(self, code: str, device_id: str, user_id: int, app: str = "ide") -> Optional[Dict]:
        """Verifica disponibilidad, incrementa el uso y asocia al dispositivo.

        Un código de otra app se trata como inexistente."""
        norm_code = code.strip().upper()
        norm_device = device_id.strip()[:128]

        with self.connection() as conn:
            cur = conn.cursor()
            # Buscar el código y bloquear la fila para evitar carreras
            cur.execute(
                "SELECT id, code, active, expires_at, max_uses, used_count "
                "FROM guest_codes WHERE code = %s AND app = %s FOR UPDATE",
                (norm_code, app),
            )
            row = cur.fetchone()
            if not row:
                return None  # Código inexistente

            c_id, c_code, active, expires_at, max_uses, used_count = row

            if not active:
                raise ValueError("Este código de invitado está desactivado.")

            if expires_at and expires_at < datetime.datetime.now():
                raise ValueError("Este código de invitado ha vencido.")

            if used_count >= max_uses:
                raise ValueError("Este código de invitado ha alcanzado el límite de usos permitidos.")

            # Verificar si este dispositivo ya usó este mismo código previamente
            cur.execute(
                "SELECT id FROM guest_device_claims WHERE guest_code_id = %s AND device_id = %s",
                (c_id, norm_device),
            )
            if cur.fetchone():
                raise ValueError("Este cupón de invitado ya fue utilizado en este dispositivo.")

            # Registrar claim e incrementar contador
            cur.execute(
                "INSERT INTO guest_device_claims (guest_code_id, device_id, user_id) VALUES (%s, %s, %s)",
                (c_id, norm_device, user_id),
            )
            cur.execute(
                "UPDATE guest_codes SET used_count = used_count + 1 WHERE id = %s",
                (c_id,),
            )

            return {
                "id": c_id,
                "code": c_code,
                "max_uses": max_uses,
                "used_count": used_count + 1,
                "app": app,
            }

    # ----------------------------------------------------------------
    # Telemetría de ejecuciones de invitados
    # ----------------------------------------------------------------
    # Las ejecuciones se registran en execution_logs (ver logs.py) junto con
    # las del resto de los usuarios. Esta consulta queda para la consola
    # (./gestionar.sh telemetria-invitados).
    def list_guest_telemetry(self, limit: int = 100) -> List[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT id, device_id, file_path, compiler_status, created_at, guest_code "
                "FROM execution_logs WHERE role = 'guest' "
                "ORDER BY created_at DESC, id DESC LIMIT %s",
                (max(1, min(int(limit), 500)),),
            )
            rows = cur.fetchall()
        return [
            {
                "id": r[0],
                "device_id": r[1] or "",
                "file_path": r[2],
                "compiler_status": r[3],
                "created_at": str(r[4]),
                "guest_code": r[5] or "N/A",
            }
            for r in rows
        ]

    # ----------------------------------------------------------------
    # Limpieza periódica de sesiones volátiles
    # ----------------------------------------------------------------
    def purge_expired_guests(self, max_age_hours: int = 4) -> List[str]:
        """Elimina los invitados cuyo último ingreso tiene más de
        ``max_age_hours`` horas y devuelve sus nombres. Volver a entrar con el
        mismo código y dispositivo reutiliza al invitado, por eso se mira el
        último ingreso y no el alta. Sus archivos se borran en cascada; la
        bitácora conserva sus ejecuciones (user_id queda NULL)."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "DELETE FROM users u WHERE u.role = 'guest' "
                "AND u.created_at < LOCALTIMESTAMP - make_interval(hours => %s) "
                "AND NOT EXISTS (SELECT 1 FROM login_history l WHERE l.user_id = u.id "
                "    AND l.success = 1 AND l.login_at >= LOCALTIMESTAMP - make_interval(hours => %s)) "
                "RETURNING u.username",
                (int(max_age_hours), int(max_age_hours)),
            )
            return [r[0] for r in cur.fetchall()]

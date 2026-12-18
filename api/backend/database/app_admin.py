"""
Administración propia de las apps (por ahora, Pampero SQL).

- ``app_admins``: quién administra cada app sin ser administrador de asado.
- ``app_activity_logs``: lo que registra el gateway de cada app (en Pampero
  SQL, consultas y verificaciones). Del resultado se guarda la cantidad de
  filas, nunca las filas.
- Usuarios con la app habilitada, con su actividad.

El alcance de un docente: los estudiantes de sus cursos activos (no
archivados) que tienen la app habilitada. Las consultas de lectura son
paginadas como las demás bitácoras (``backend/database/logs.py``).
"""

from typing import Dict, List, Optional

from backend.database.logs import _clean_page, _ts, _Where

# Largos máximos de lo que se guarda (un valor absurdo no hace fallar el
# registro).
MAX_INPUT_CHARS = 20000
MAX_ERROR_CHARS = 2000

# Estudiantes de los cursos activos de un docente (%s = id del docente).
_TEACHER_STUDENTS = """
    SELECT cs.user_id FROM course_students cs
    JOIN course_teachers ct ON ct.course_id = cs.course_id
    JOIN courses c ON c.id = cs.course_id
    WHERE ct.user_id = %s AND c.archived_at IS NULL
"""


class AppAdminMixin:
    # ----------------------------------------------------------------
    # Administradores de cada app
    # ----------------------------------------------------------------
    def is_app_admin(self, user_id: int, app: str) -> bool:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT 1 FROM app_admins WHERE app = %s AND user_id = %s", (app, user_id))
            return cur.fetchone() is not None

    def admin_apps_for_users(self, user_ids: List[int]) -> Dict[int, List[str]]:
        """Apps que administra cada usuario (para la administración de asado)."""
        if not user_ids:
            return {}
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT user_id, app FROM app_admins WHERE user_id = ANY(%s) ORDER BY app",
                        (list(user_ids),))
            result: Dict[int, List[str]] = {}
            for user_id, app in cur.fetchall():
                result.setdefault(user_id, []).append(app)
            return result

    def set_app_admin(self, user_id: int, app: str, admin: bool, by: str = "") -> None:
        with self.connection() as conn:
            cur = conn.cursor()
            if admin:
                cur.execute(
                    "INSERT INTO app_admins (app, user_id, created_by) VALUES (%s, %s, %s) "
                    "ON CONFLICT DO NOTHING",
                    (app, user_id, by[:64] or None),
                )
            else:
                cur.execute("DELETE FROM app_admins WHERE app = %s AND user_id = %s", (app, user_id))

    def teacher_has_app_students(self, teacher_id: int, app: str) -> bool:
        """¿El docente tiene en sus cursos activos algún estudiante con la app?"""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"""
                SELECT 1 FROM user_apps ua JOIN users u ON u.id = ua.user_id
                WHERE ua.app = %s AND ua.enabled AND u.role = 'student'
                  AND ua.user_id IN ({_TEACHER_STUDENTS})
                LIMIT 1
                """,
                (app, teacher_id),
            )
            return cur.fetchone() is not None

    # ----------------------------------------------------------------
    # Registro de actividad (lo escribe el gateway)
    # ----------------------------------------------------------------
    def record_app_activity(self, app: str, action: str, user: Dict, ip: str = "",
                            device_id: str = "", input_text: str = "", guide: Optional[str] = None,
                            exercise: Optional[str] = None, status_code: int = 0,
                            success: bool = False, correct: Optional[bool] = None,
                            row_count: Optional[int] = None, duration_ms: Optional[int] = None,
                            error: Optional[str] = None) -> None:
        guest = user.get("role") == "guest"
        with self.connection() as conn:
            conn.cursor().execute(
                """
                INSERT INTO app_activity_logs
                    (app, action, user_id, username, role, guest_code, device_id, ip, input,
                     guide, exercise, status_code, success, correct, row_count, duration_ms, error)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    app, action[:16],
                    None if guest else user.get("id"),
                    (user.get("username") or "")[:64], (user.get("role") or "")[:16],
                    (user.get("guest_code") or "")[:64] or None if guest else None,
                    (device_id or "")[:128] or None,
                    (ip or "")[:64],
                    (input_text or "")[:MAX_INPUT_CHARS],
                    (guide or "")[:64] or None, (exercise or "")[:64] or None,
                    status_code, success, correct, row_count, duration_ms,
                    (error or "")[:MAX_ERROR_CHARS] or None,
                ),
            )

    def list_app_activity(self, app: str, scope: str = "users", q: str = "", role: str = "",
                          action: str = "", result: str = "", date_from=None, date_to=None,
                          page=1, page_size=25, teacher_id: Optional[int] = None,
                          user_id: Optional[int] = None) -> Dict:
        """Listado sin el SQL completo (se pide con get_app_activity).

        ``teacher_id``: solo los estudiantes de sus cursos activos.
        """
        page, page_size = _clean_page(page, page_size)
        where = _Where()
        where.add("l.app = %s", app)
        if scope == "guests":
            where.add("l.role = 'guest'")
            where.text(["l.guest_code", "l.device_id", "l.ip", "l.input"], q)
        else:
            where.add("l.role <> 'guest'")
            where.text(["l.username", "l.device_id", "l.ip", "l.input"], q)
            if role:
                where.add("l.role = %s", role)
        if teacher_id is not None:
            where.add(f"l.role = 'student' AND l.user_id IN ({_TEACHER_STUDENTS})", teacher_id)
        if user_id is not None:
            where.add("l.user_id = %s", user_id)
        if action:
            where.add("l.action = %s", action)
        if result == "ok":
            where.add("l.success")
        elif result == "error":
            where.add("NOT l.success")
        elif result == "correct":
            where.add("l.correct IS TRUE")
        elif result == "incorrect":
            where.add("l.correct IS FALSE")
        where.date_range("l.created_at", date_from, date_to)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) FROM app_activity_logs l {where.sql()}", tuple(where.params))
            total = cur.fetchone()[0]
            cur.execute(
                f"""
                SELECT l.id, l.created_at, l.action, l.user_id, l.username, l.role, l.guest_code,
                       l.device_id, l.ip, LEFT(l.input, 200), l.guide, l.exercise, l.status_code,
                       l.success, l.correct, l.row_count, l.duration_ms
                FROM app_activity_logs l {where.sql()}
                ORDER BY l.created_at DESC, l.id DESC
                LIMIT %s OFFSET %s
                """,
                tuple(where.params) + (page_size, (page - 1) * page_size),
            )
            rows = cur.fetchall()
        items = [
            {
                "id": r[0], "created_at": _ts(r[1]), "action": r[2], "user_id": r[3],
                "username": r[4], "role": r[5], "guest_code": r[6], "device_id": r[7] or "",
                "ip": r[8] or "", "input": r[9] or "", "guide": r[10], "exercise": r[11],
                "status_code": r[12], "success": r[13], "correct": r[14], "row_count": r[15],
                "duration_ms": r[16],
            }
            for r in rows
        ]
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    def get_app_activity(self, app: str, log_id: int) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT id, created_at, action, user_id, username, role, guest_code, device_id, ip,
                       input, guide, exercise, status_code, success, correct, row_count,
                       duration_ms, error
                FROM app_activity_logs WHERE app = %s AND id = %s
                """,
                (app, log_id),
            )
            r = cur.fetchone()
        if not r:
            return None
        return {
            "id": r[0], "created_at": _ts(r[1]), "action": r[2], "user_id": r[3],
            "username": r[4], "role": r[5], "guest_code": r[6], "device_id": r[7] or "",
            "ip": r[8] or "", "input": r[9] or "", "guide": r[10], "exercise": r[11],
            "status_code": r[12], "success": r[13], "correct": r[14], "row_count": r[15],
            "duration_ms": r[16], "error": r[17] or "",
        }

    # ----------------------------------------------------------------
    # Usuarios con la app habilitada
    # ----------------------------------------------------------------
    def list_app_users(self, app: str, q: str = "", role: str = "", page=1, page_size=25,
                       teacher_id: Optional[int] = None) -> Dict:
        """Cuentas con la app habilitada, con el código con que la
        habilitaron, sus consultas registradas y su última actividad."""
        page, page_size = _clean_page(page, page_size)
        where = _Where()
        where.add("ua.app = %s AND ua.enabled", app)
        where.add("u.role <> 'guest'")
        where.text(["u.username", "u.email"], q)
        if role:
            where.add("u.role = %s", role)
        if teacher_id is not None:
            where.add(f"u.role = 'student' AND u.id IN ({_TEACHER_STUDENTS})", teacher_id)
        base = ("FROM user_apps ua JOIN users u ON u.id = ua.user_id "
                f"LEFT JOIN app_access_codes ac ON ac.id = ua.access_code_id {where.sql()}")
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) {base}", tuple(where.params))
            total = cur.fetchone()[0]
            cur.execute(
                f"""
                SELECT u.id, u.username, u.email, u.role, ua.created_at, ac.code,
                       (SELECT COUNT(*) FROM app_activity_logs l
                        WHERE l.app = ua.app AND l.user_id = u.id),
                       (SELECT MAX(l.created_at) FROM app_activity_logs l
                        WHERE l.app = ua.app AND l.user_id = u.id)
                {base}
                ORDER BY u.username
                LIMIT %s OFFSET %s
                """,
                tuple(where.params) + (page_size, (page - 1) * page_size),
            )
            rows = cur.fetchall()
        items = [
            {
                "id": r[0], "username": r[1], "email": r[2], "role": r[3],
                "enabled_at": _ts(r[4]), "access_code": r[5] or "",
                "activity_count": r[6], "last_activity": _ts(r[7]),
            }
            for r in rows
        ]
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    def user_has_app_enabled(self, user_id: int, app: str) -> bool:
        """Habilitada en la cuenta (a diferencia de user_has_app, no cuenta
        que los administradores de asado entren a todas)."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT 1 FROM user_apps WHERE user_id = %s AND app = %s AND enabled",
                        (user_id, app))
            return cur.fetchone() is not None

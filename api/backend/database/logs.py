"""
Bitácoras: ejecuciones, acciones, inicios de sesión y cambios de contraseña.

Escritura: ``record_action`` y el ciclo ``start_execution`` →
``finish_compile`` → ``finish_execution``. Ninguna de ellas debe hacer
fallar la operación que registran: los llamadores las envuelven en
try/except (ver ``BaseHandler.audit``).

Lectura: todas las consultas del panel de administración son paginadas en el
servidor (``page`` desde 1, ``page_size`` hasta 100) y devuelven
``{"items", "total", "page", "page_size"}``. Los filtros se arman siempre con
parámetros (%s), nunca concatenando valores del usuario.
"""

import datetime
import json
from typing import Dict, List, Optional, Tuple

MAX_PAGE_SIZE = 100
# Columnas de texto recortadas a su largo en la base para que un valor
# absurdo no haga fallar el registro.
_MAX_TARGET = 256
_MAX_OUTPUT_CHARS = 256 * 1024


def _clean_page(page, page_size) -> Tuple[int, int]:
    try:
        page = max(1, int(page))
    except (TypeError, ValueError):
        page = 1
    try:
        page_size = min(MAX_PAGE_SIZE, max(1, int(page_size)))
    except (TypeError, ValueError):
        page_size = 25
    return page, page_size


def _parse_date(value) -> Optional[datetime.date]:
    if not value:
        return None
    try:
        return datetime.date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


class _Where:
    """Acumula condiciones y parámetros de un WHERE."""

    def __init__(self):
        self.conditions: List[str] = []
        self.params: List = []

    def add(self, condition: str, *params):
        self.conditions.append(condition)
        self.params.extend(params)

    def date_range(self, column: str, date_from, date_to):
        # "hasta" incluye el día completo: < día siguiente.
        start = _parse_date(date_from)
        end = _parse_date(date_to)
        if start:
            self.add(f"{column} >= %s", start)
        if end:
            self.add(f"{column} < %s", end + datetime.timedelta(days=1))

    def text(self, columns: List[str], q: str):
        q = (q or "").strip()[:128]
        if not q:
            return
        # ILIKE con comodines escapados: el texto se busca tal cual.
        pattern = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        self.add("(" + " OR ".join(f"{c} ILIKE %s" for c in columns) + ")",
                 *([pattern] * len(columns)))

    def sql(self) -> str:
        return ("WHERE " + " AND ".join(self.conditions)) if self.conditions else ""


def _ts(value) -> Optional[str]:
    return str(value) if value is not None else None


class LogsMixin:
    # ----------------------------------------------------------------
    # Acciones
    # ----------------------------------------------------------------
    def record_action(self, actor: Optional[Dict], action: str, target: str = "",
                      details: Optional[Dict] = None, ip: str = "", user_agent: str = "") -> None:
        """Registra una acción. ``actor`` None = consola del servidor."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO action_logs
                    (actor_user_id, actor_username, actor_role, action, target, details, ip, user_agent)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    actor.get("id") if actor else None,
                    ((actor or {}).get("username") or "consola")[:64],
                    ((actor or {}).get("role") or "system")[:16],
                    action[:48],
                    (target or "")[:_MAX_TARGET],
                    json.dumps(details, ensure_ascii=False, default=str) if details else None,
                    (ip or "")[:64],
                    (user_agent or "")[:512],
                ),
            )

    def list_actions(self, q: str = "", role: str = "", action: str = "",
                     date_from=None, date_to=None, page=1, page_size=25) -> Dict:
        page, page_size = _clean_page(page, page_size)
        where = _Where()
        where.text(["a.actor_username", "a.target", "a.action", "a.ip"], q)
        if role:
            where.add("a.actor_role = %s", role)
        if action:
            # "user" filtra la categoría completa (user.create, user.update...).
            if "." in action:
                where.add("a.action = %s", action)
            else:
                where.add("a.action LIKE %s", action.replace("%", "") + ".%")
        where.date_range("a.created_at", date_from, date_to)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) FROM action_logs a {where.sql()}", tuple(where.params))
            total = cur.fetchone()[0]
            cur.execute(
                f"""
                SELECT a.id, a.created_at, a.actor_user_id, a.actor_username, a.actor_role,
                       a.action, a.target, a.details, a.ip, a.user_agent
                FROM action_logs a {where.sql()}
                ORDER BY a.created_at DESC, a.id DESC
                LIMIT %s OFFSET %s
                """,
                tuple(where.params) + (page_size, (page - 1) * page_size),
            )
            rows = cur.fetchall()
        items = [
            {
                "id": r[0], "created_at": _ts(r[1]), "actor_user_id": r[2],
                "actor_username": r[3], "actor_role": r[4], "action": r[5],
                "target": r[6] or "", "details": r[7] or {}, "ip": r[8] or "",
                "user_agent": r[9] or "",
            }
            for r in rows
        ]
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    # ----------------------------------------------------------------
    # Ejecuciones
    # ----------------------------------------------------------------
    def start_execution(self, user: Dict, file_path: str, source_code: str, ip: str = "") -> int:
        """Crea el registro al empezar a compilar y devuelve su id."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO execution_logs
                    (user_id, username, role, guest_code_id, guest_code, device_id,
                     file_path, source_code, ip)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (
                    user.get("id"), (user.get("username") or "")[:64], (user.get("role") or "")[:16],
                    user.get("guest_code_id"), (user.get("guest_code") or None),
                    (user.get("device_id") or None),
                    file_path[:512], source_code or "", (ip or "")[:64],
                ),
            )
            return cur.fetchone()[0]

    def finish_compile(self, log_id: int, status: str, output: str = "",
                       error_count: int = 0, warning_count: int = 0) -> None:
        with self.connection() as conn:
            cur = conn.cursor()
            # Si no compiló, la ejecución termina acá.
            finished = "CURRENT_TIMESTAMP" if status != "ok" else "NULL"
            cur.execute(
                f"""
                UPDATE execution_logs
                SET compiler_status = %s, compiler_output = %s, error_count = %s,
                    warning_count = %s, finished_at = {finished}
                WHERE id = %s
                """,
                (status[:16], (output or "")[:_MAX_OUTPUT_CHARS], int(error_count),
                 int(warning_count), log_id),
            )

    def finish_execution(self, log_id: int, end_reason: str, exit_code: Optional[int],
                         duration_ms: Optional[int]) -> None:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                UPDATE execution_logs
                SET end_reason = %s, exit_code = %s, duration_ms = %s,
                    finished_at = CURRENT_TIMESTAMP,
                    -- Cortada mientras compilaba (Detener, cierre de pestaña).
                    compiler_status = CASE WHEN compiler_status = 'compiling'
                                           THEN 'aborted' ELSE compiler_status END
                WHERE id = %s
                """,
                ((end_reason or "")[:32], exit_code, duration_ms, log_id),
            )

    def count_user_executions(self, user_id: int) -> int:
        """Ejecuciones registradas del usuario (cupo de invitados)."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT COUNT(*) FROM execution_logs WHERE user_id = %s", (user_id,))
            return cur.fetchone()[0]

    def list_executions(self, scope: str = "users", q: str = "", role: str = "",
                        status: str = "", end_reason: str = "", date_from=None,
                        date_to=None, page=1, page_size=25) -> Dict:
        """Listado sin código ni salida (se piden con get_execution)."""
        page, page_size = _clean_page(page, page_size)
        where = _Where()
        if scope == "guests":
            where.add("e.role = 'guest'")
            where.text(["e.username", "e.file_path", "e.guest_code", "e.device_id", "e.ip"], q)
        else:
            where.add("e.role <> 'guest'")
            where.text(["e.username", "e.file_path", "e.ip"], q)
            if role:
                where.add("e.role = %s", role)
        if status:
            where.add("e.compiler_status = %s", status)
        if end_reason:
            if end_reason == "exit_error":
                where.add("e.end_reason = 'finished' AND e.exit_code <> 0")
            else:
                where.add("e.end_reason = %s", end_reason)
        where.date_range("e.created_at", date_from, date_to)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) FROM execution_logs e {where.sql()}", tuple(where.params))
            total = cur.fetchone()[0]
            cur.execute(
                f"""
                SELECT e.id, e.created_at, e.user_id, e.username, e.role, e.guest_code,
                       e.device_id, e.file_path, e.compiler_status, e.error_count,
                       e.warning_count, e.end_reason, e.exit_code, e.duration_ms, e.ip
                FROM execution_logs e {where.sql()}
                ORDER BY e.created_at DESC, e.id DESC
                LIMIT %s OFFSET %s
                """,
                tuple(where.params) + (page_size, (page - 1) * page_size),
            )
            rows = cur.fetchall()
        items = [
            {
                "id": r[0], "created_at": _ts(r[1]), "user_id": r[2], "username": r[3],
                "role": r[4], "guest_code": r[5], "device_id": r[6], "file_path": r[7],
                "compiler_status": r[8], "error_count": r[9], "warning_count": r[10],
                "end_reason": r[11], "exit_code": r[12], "duration_ms": r[13], "ip": r[14] or "",
            }
            for r in rows
        ]
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    def get_execution(self, log_id: int) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT id, created_at, finished_at, username, role, guest_code, device_id,
                       file_path, source_code, compiler_status, compiler_output,
                       error_count, warning_count, end_reason, exit_code, duration_ms, ip
                FROM execution_logs WHERE id = %s
                """,
                (log_id,),
            )
            r = cur.fetchone()
        if not r:
            return None
        return {
            "id": r[0], "created_at": _ts(r[1]), "finished_at": _ts(r[2]), "username": r[3],
            "role": r[4], "guest_code": r[5], "device_id": r[6], "file_path": r[7],
            "source_code": r[8] or "", "compiler_status": r[9], "compiler_output": r[10] or "",
            "error_count": r[11], "warning_count": r[12], "end_reason": r[13],
            "exit_code": r[14], "duration_ms": r[15], "ip": r[16] or "",
        }

    # ----------------------------------------------------------------
    # Inicios de sesión
    # ----------------------------------------------------------------
    def list_logins(self, q: str = "", role: str = "", success: str = "",
                    date_from=None, date_to=None, page=1, page_size=25) -> Dict:
        page, page_size = _clean_page(page, page_size)
        where = _Where()
        where.text(["l.username", "l.ip", "l.user_agent"], q)
        if role:
            where.add("u.role = %s", role)
        if success in ("ok", "fail"):
            where.add("l.success = %s", 1 if success == "ok" else 0)
        where.date_range("l.login_at", date_from, date_to)
        base = f"FROM login_history l LEFT JOIN users u ON u.id = l.user_id {where.sql()}"
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) {base}", tuple(where.params))
            total = cur.fetchone()[0]
            cur.execute(
                f"""
                SELECT l.id, l.login_at, l.user_id, l.username, u.role, l.success, l.ip, l.user_agent
                {base}
                ORDER BY l.login_at DESC, l.id DESC
                LIMIT %s OFFSET %s
                """,
                tuple(where.params) + (page_size, (page - 1) * page_size),
            )
            rows = cur.fetchall()
        items = [
            {
                "id": r[0], "login_at": _ts(r[1]), "user_id": r[2], "username": r[3],
                "role": r[4], "success": bool(r[5]), "ip": r[6] or "", "user_agent": r[7] or "",
            }
            for r in rows
        ]
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    # ----------------------------------------------------------------
    # Cambios de contraseña hechos por otra persona
    # ----------------------------------------------------------------
    def list_password_resets_paged(self, q: str = "", actor_role: str = "", date_from=None,
                                   date_to=None, page=1, page_size=25) -> Dict:
        page, page_size = _clean_page(page, page_size)
        where = _Where()
        where.text(["a.target_username", "a.actor_username", "a.ip"], q)
        if actor_role:
            where.add("a.actor_role = %s", actor_role)
        where.date_range("a.created_at", date_from, date_to)
        base = f"FROM password_reset_audit a LEFT JOIN courses c ON c.id = a.course_id {where.sql()}"
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) {base}", tuple(where.params))
            total = cur.fetchone()[0]
            cur.execute(
                f"""
                SELECT a.id, a.created_at, a.target_username, a.actor_username, a.actor_role,
                       c.short_name, a.ip, a.user_agent
                {base}
                ORDER BY a.created_at DESC, a.id DESC
                LIMIT %s OFFSET %s
                """,
                tuple(where.params) + (page_size, (page - 1) * page_size),
            )
            rows = cur.fetchall()
        items = [
            {
                "id": r[0], "created_at": _ts(r[1]), "target_username": r[2],
                "actor_username": r[3], "actor_role": r[4], "course": r[5],
                "ip": r[6] or "", "user_agent": r[7] or "",
            }
            for r in rows
        ]
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    # ----------------------------------------------------------------
    # Retención
    # ----------------------------------------------------------------
    def purge_logs(self, days: int) -> Dict[str, int]:
        """Borra ejecuciones, acciones, inicios de sesión y actividad de las
        apps del gateway más viejos que ``days`` días, y el cupo de invitados
        de esas apps que no se usa hace ese tiempo (como el del IDE, que se
        cuenta en execution_logs). La auditoría de contraseñas no se purga."""
        # El corte se calcula en la base (LOCALTIMESTAMP), con el mismo reloj
        # que llenó las columnas con CURRENT_TIMESTAMP.
        days = max(1, int(days))
        removed = {}
        with self.connection() as conn:
            cur = conn.cursor()
            for table, column in (("execution_logs", "created_at"),
                                  ("action_logs", "created_at"),
                                  ("login_history", "login_at"),
                                  ("app_activity_logs", "created_at"),
                                  ("app_guest_usage", "updated_at")):
                cur.execute(
                    f"DELETE FROM {table} WHERE {column} < LOCALTIMESTAMP - make_interval(days => %s)",
                    (days,),
                )
                removed[table] = cur.rowcount
        return removed

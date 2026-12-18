"""
Tickets del formulario público de soporte y respuestas del administrador.
"""

from typing import Dict, Optional

from backend.database.logs import _Where, _clean_page, _ts

TICKET_CATEGORIES = ("bloqueo", "cuenta", "consulta", "pampero", "visualizador", "otro")
TICKET_STATUSES = ("abierto", "resuelto")

_COLUMNS = ("t.id, t.category, t.name, t.email, t.subject, t.message, t.status, t.user_id, "
            "t.username, t.ip, t.user_agent, t.device_id, t.created_at, t.resolved_at, "
            "t.resolved_by_username, t.account_hint, "
            "(SELECT COUNT(*) FROM support_replies r WHERE r.ticket_id = t.id) AS replies")


def _row_to_ticket(r) -> Dict:
    return {
        "id": r[0], "category": r[1], "name": r[2], "email": r[3], "subject": r[4],
        "message": r[5], "status": r[6], "user_id": r[7], "username": r[8], "ip": r[9],
        "user_agent": r[10], "device_id": r[11], "created_at": _ts(r[12]),
        "resolved_at": _ts(r[13]), "resolved_by": r[14], "account_hint": r[15], "replies": r[16],
    }


class SupportMixin:
    def create_ticket(self, category: str, name: str, email: str, subject: str, message: str,
                      user: Optional[Dict], ip: str, user_agent: str,
                      device_id: Optional[str], account_hint: str = "") -> Dict:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "INSERT INTO support_tickets (category, name, email, subject, message, user_id, "
                "username, ip, user_agent, device_id, account_hint) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
                (category, name[:128], email[:254], subject[:200], message,
                 user["id"] if user else None, user["username"][:64] if user else None,
                 (ip or "")[:64], (user_agent or "")[:512], (device_id or None) and device_id[:128],
                 (account_hint or None) and account_hint[:128]),
            )
            ticket_id = cur.fetchone()[0]
        return self.get_ticket(ticket_id)

    def list_tickets_for_user(self, user_id: int, limit: int = 50) -> list:
        """Consultas de un usuario (app Soporte), con sus respuestas."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT id FROM support_tickets WHERE user_id = %s "
                        "ORDER BY created_at DESC, id DESC LIMIT %s", (user_id, limit))
            ids = [r[0] for r in cur.fetchall()]
        tickets = []
        for ticket_id in ids:
            t = self.get_ticket(ticket_id)
            # Datos internos que el usuario no necesita ver.
            for key in ("ip", "user_agent", "device_id", "account_hint"):
                t.pop(key, None)
            tickets.append(t)
        return tickets

    def count_recent_tickets_from_ip(self, ip: str, minutes: int = 60) -> int:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT COUNT(*) FROM support_tickets WHERE ip = %s "
                "AND created_at > LOCALTIMESTAMP - make_interval(mins => %s)",
                (ip, int(minutes)),
            )
            return cur.fetchone()[0]

    def get_ticket(self, ticket_id: int) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT {_COLUMNS} FROM support_tickets t WHERE t.id = %s", (ticket_id,))
            row = cur.fetchone()
            if not row:
                return None
            ticket = _row_to_ticket(row)
            cur.execute(
                "SELECT id, admin_username, message, delivery, created_at FROM support_replies "
                "WHERE ticket_id = %s ORDER BY created_at, id",
                (ticket_id,),
            )
            ticket["reply_list"] = [
                {"id": r[0], "admin": r[1], "message": r[2], "delivery": r[3], "created_at": _ts(r[4])}
                for r in cur.fetchall()
            ]
        return ticket

    def list_tickets(self, status: str = "", category: str = "", q: str = "",
                     date_from=None, date_to=None, page=1, page_size=25) -> Dict:
        page, page_size = _clean_page(page, page_size)
        where = _Where()
        if status in TICKET_STATUSES:
            where.add("t.status = %s", status)
        if category in TICKET_CATEGORIES:
            where.add("t.category = %s", category)
        where.text(["t.name", "t.email", "t.subject", "t.message", "t.username", "t.account_hint", "t.ip"], q)
        where.date_range("t.created_at", date_from, date_to)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) FROM support_tickets t {where.sql()}", tuple(where.params))
            total = cur.fetchone()[0]
            cur.execute(
                f"SELECT {_COLUMNS} FROM support_tickets t {where.sql()} "
                f"ORDER BY (t.status = 'abierto') DESC, t.created_at DESC, t.id DESC "
                f"LIMIT %s OFFSET %s",
                tuple(where.params) + (page_size, (page - 1) * page_size),
            )
            items = []
            for r in cur.fetchall():
                item = _row_to_ticket(r)
                # El listado no lleva el mensaje completo.
                item["message"] = item["message"][:160]
                items.append(item)
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    def count_open_tickets(self) -> int:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT COUNT(*) FROM support_tickets WHERE status = 'abierto'")
            return cur.fetchone()[0]

    def add_ticket_reply(self, ticket_id: int, admin: Dict, message: str, delivery: str) -> None:
        with self.connection() as conn:
            conn.cursor().execute(
                "INSERT INTO support_replies (ticket_id, admin_id, admin_username, message, delivery) "
                "VALUES (%s, %s, %s, %s, %s)",
                (ticket_id, admin["id"], admin["username"][:64], message, delivery),
            )

    def set_ticket_status(self, ticket_id: int, status: str, admin: Dict) -> bool:
        with self.connection() as conn:
            cur = conn.cursor()
            if status == "resuelto":
                cur.execute(
                    "UPDATE support_tickets SET status = 'resuelto', resolved_at = LOCALTIMESTAMP, "
                    "resolved_by_username = %s WHERE id = %s",
                    (admin["username"][:64], ticket_id),
                )
            else:
                cur.execute(
                    "UPDATE support_tickets SET status = 'abierto', resolved_at = NULL, "
                    "resolved_by_username = NULL WHERE id = %s",
                    (ticket_id,),
                )
            return cur.rowcount > 0

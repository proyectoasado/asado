"""
Bloqueos de acceso por usuario, IP o dispositivo de invitado.

Un bloqueo está activo mientras no se levante (``revoked_at``) ni venza
(``expires_at``; NULL = indefinido). Levantar un bloqueo no lo borra: queda
el historial con quién y cuándo.
"""

import datetime
from typing import Dict, List, Optional

from backend.database.logs import _Where, _clean_page, _ts

BLOCK_KINDS = ("user", "ip", "device")

_ACTIVE = "revoked_at IS NULL AND (expires_at IS NULL OR expires_at > LOCALTIMESTAMP)"


def _row_to_block(r) -> Dict:
    return {
        "id": r[0], "kind": r[1], "value": r[2], "label": r[3], "reason": r[4],
        "expires_at": _ts(r[5]), "created_by": r[6], "created_at": _ts(r[7]),
        "revoked_at": _ts(r[8]), "revoked_by": r[9], "active": bool(r[10]),
    }


_COLUMNS = (f"id, kind, value, label, reason, expires_at, created_by_username, created_at, "
            f"revoked_at, revoked_by_username, ({_ACTIVE}) AS active")


class BlocksMixin:
    def create_block(self, kind: str, value: str, label: str, reason: str,
                     expires_at: Optional[datetime.datetime], actor: Optional[Dict]) -> Dict:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"INSERT INTO access_blocks (kind, value, label, reason, expires_at, created_by, "
                f"created_by_username) VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING {_COLUMNS}",
                (kind, value[:128], (label or "")[:128], (reason or "")[:500], expires_at,
                 actor["id"] if actor else None, (actor["username"] if actor else "consola")[:64]),
            )
            return _row_to_block(cur.fetchone())

    def revoke_block(self, block_id: int, actor: Optional[Dict]) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"UPDATE access_blocks SET revoked_at = LOCALTIMESTAMP, revoked_by_username = %s "
                f"WHERE id = %s AND revoked_at IS NULL RETURNING {_COLUMNS}",
                ((actor["username"] if actor else "consola")[:64], block_id),
            )
            row = cur.fetchone()
        return _row_to_block(row) if row else None

    def find_active_block(self, user_id: Optional[int] = None, ip: str = "",
                          device_id: str = "") -> Optional[Dict]:
        """Primer bloqueo activo que alcanza a este usuario, IP o dispositivo."""
        where = _Where()
        options = []
        if user_id is not None:
            options.append(("(kind = 'user' AND value = %s)", str(user_id)))
        if ip:
            options.append(("(kind = 'ip' AND value = %s)", ip))
        if device_id:
            options.append(("(kind = 'device' AND value = %s)", device_id))
        if not options:
            return None
        where.add("(" + " OR ".join(o[0] for o in options) + ")", *[o[1] for o in options])
        where.add(_ACTIVE)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT {_COLUMNS} FROM access_blocks {where.sql()} "
                        f"ORDER BY created_at DESC LIMIT 1", tuple(where.params))
            row = cur.fetchone()
        return _row_to_block(row) if row else None

    def list_blocks(self, status: str = "active", kind: str = "", q: str = "",
                    page=1, page_size=25) -> Dict:
        page, page_size = _clean_page(page, page_size)
        where = _Where()
        if status == "active":
            where.add(_ACTIVE)
        elif status == "inactive":
            where.add(f"NOT ({_ACTIVE})")
        if kind in BLOCK_KINDS:
            where.add("kind = %s", kind)
        where.text(["value", "label", "reason", "created_by_username"], q)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) FROM access_blocks {where.sql()}", tuple(where.params))
            total = cur.fetchone()[0]
            cur.execute(
                f"SELECT {_COLUMNS} FROM access_blocks {where.sql()} "
                f"ORDER BY created_at DESC, id DESC LIMIT %s OFFSET %s",
                tuple(where.params) + (page_size, (page - 1) * page_size),
            )
            items = [_row_to_block(r) for r in cur.fetchall()]
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    def blocked_user_ids(self, user_ids: List[int]) -> Dict[int, Dict]:
        """Bloqueos activos de varios usuarios (para el listado del panel)."""
        if not user_ids:
            return {}
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"SELECT {_COLUMNS} FROM access_blocks WHERE kind = 'user' AND value = ANY(%s) "
                f"AND {_ACTIVE} ORDER BY created_at",
                ([str(i) for i in user_ids],),
            )
            return {int(b["value"]): b for b in map(_row_to_block, cur.fetchall())}

    def guest_user_ids_for_device(self, device_id: str) -> List[int]:
        """Invitados vinculados a un dispositivo (para cerrar sus sesiones)."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT DISTINCT user_id FROM guest_device_claims "
                "WHERE device_id = %s AND user_id IS NOT NULL",
                (device_id,),
            )
            return [r[0] for r in cur.fetchall()]

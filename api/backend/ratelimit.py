"""
Límite simple de intentos fallidos (por ejemplo, al probar códigos de acceso
a una app). Cuenta los fallos por clave en una ventana fija: en Valkey si
está configurado (vale entre varias instancias de la API) o en la memoria
del proceso.
"""

import threading
import time
from typing import Dict, Tuple

_memory: Dict[str, Tuple[int, float]] = {}
_lock = threading.Lock()


def _client():
    try:
        from backend.sessions import sessions
        return getattr(sessions, "redis", None)
    except Exception:
        return None


def failures(key: str) -> int:
    client = _client()
    if client is not None:
        try:
            value = client.execute("GET", f"c23:rl:{key}")
            return int(value or 0)
        except Exception:
            pass
    with _lock:
        count, until = _memory.get(key, (0, 0.0))
        return count if until > time.time() else 0


def add_failure(key: str, window_seconds: int) -> int:
    client = _client()
    if client is not None:
        try:
            count = int(client.execute("INCR", f"c23:rl:{key}"))
            if count == 1:
                client.execute("EXPIRE", f"c23:rl:{key}", str(window_seconds))
            return count
        except Exception:
            pass
    now = time.time()
    with _lock:
        for k in [k for k, (_, until) in _memory.items() if until <= now]:
            del _memory[k]
        count, until = _memory.get(key, (0, now + window_seconds))
        _memory[key] = (count + 1, until)
        return count + 1

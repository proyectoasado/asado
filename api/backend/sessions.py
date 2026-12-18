"""
Sesiones con expiración absoluta y por inactividad.

Dos almacenes con la misma interfaz:

- ``RedisSessionStore`` (cuando se define REDIS_URL): las sesiones sobreviven
  a reinicios de la API y se comparten entre instancias. En Redis se guarda
  el SHA-256 del token, nunca el token en sí.
- ``MemorySessionStore``: en memoria del proceso, para desarrollo y tests.
"""

import hashlib
import json
import secrets
import time
from typing import Dict, Optional

from backend import config
from backend.redis_client import RedisClient


def _max_age() -> int:
    return config.SESSION_MAX_AGE_HOURS * 3600


def _idle() -> int:
    return config.SESSION_IDLE_MINUTES * 60


def _valid_token(token) -> bool:
    return bool(token) and isinstance(token, str) and len(token) <= 128


def guest_expired(user: Optional[dict]) -> bool:
    """Una sesión de invitado vence a las GUEST_SESSION_HOURS de su ingreso,
    aunque siga activa (guest_expires_at se fija en el login, en epoch)."""
    if not user or user.get("role") != "guest":
        return False
    expires_at = user.get("guest_expires_at")
    return expires_at is not None and time.time() >= float(expires_at)


class MemorySessionStore:
    """Almacén en memoria del proceso (solo desarrollo/tests).

    No sirve con varias instancias de la API: cada proceso tendría su propio
    diccionario y el usuario quedaría autenticado solo en una de ellas.
    """

    backend_name = "memoria"

    def __init__(self):
        # token -> {"user": dict, "created": float, "last_seen": float}
        self._sessions: Dict[str, dict] = {}

    @staticmethod
    def _now() -> float:
        # time.monotonic() no retrocede si el reloj del sistema se ajusta
        # (NTP, cambio de hora), a diferencia de time.time().
        return time.monotonic()

    def _expired(self, session: dict, now: float) -> bool:
        # Dos condiciones independientes: duración absoluta desde la creación
        # y ventana de inactividad desde el último acceso.
        return now - session["created"] > _max_age() or now - session["last_seen"] > _idle()

    def purge_expired(self) -> int:
        # Recorre una copia de las claves para poder borrar durante la
        # iteración sin alterar el diccionario en uso.
        now = self._now()
        expired = [t for t, s in self._sessions.items() if self._expired(s, now)]
        for token in expired:
            del self._sessions[token]
        return len(expired)

    def create(self, user: dict) -> str:
        # token_urlsafe(32) entrega ~256 bits de entropía: no adivinable.
        # El token en claro solo viaja al cliente; en Redis se guarda su hash.
        token = secrets.token_urlsafe(32)
        now = self._now()
        self._sessions[token] = {"user": dict(user), "created": now, "last_seen": now}
        return token

    def get_user(self, token: Optional[str]) -> Optional[dict]:
        if not _valid_token(token):
            return None
        session = self._sessions.get(token)
        if not session:
            return None
        now = self._now()
        if self._expired(session, now) or guest_expired(session["user"]):
            # Limpieza perezosa: no hace falta esperar al purge periódico.
            del self._sessions[token]
            return None
        # Cada acceso renueva la ventana de inactividad.
        session["last_seen"] = now
        return session["user"]

    def destroy(self, token: Optional[str]) -> bool:
        if token and token in self._sessions:
            del self._sessions[token]
            return True
        return False

    def update_user(self, user: dict) -> None:
        # Se usa cuando un admin cambia el rol o el nombre: las sesiones
        # abiertas deben reflejar los datos nuevos sin reautenticar.
        for session in self._sessions.values():
            if session["user"].get("id") == user.get("id"):
                session["user"] = {**session["user"], **user}

    def invalidate_user(self, user_id: int, except_token: Optional[str] = None) -> int:
        # Cierre masivo (cambio de contraseña, reset por docente/admin).
        # except_token permite conservar la sesión desde la que se hizo el
        # cambio para no expulsar al propio usuario.
        removed = 0
        for token, session in list(self._sessions.items()):
            if token != except_token and session["user"].get("id") == user_id:
                del self._sessions[token]
                removed += 1
        return removed


class RedisSessionStore:
    """Sesiones en Redis: sobreviven reinicios y se comparten entre réplicas.

    Estructura de claves:

    - ``c23:sess:<sha256(token)>`` → JSON de la sesión con TTL.
    - ``c23:user_sess:<id>`` → set con los hashes de todas las sesiones del
      usuario, para poder cerrarlas todas de una vez.
    """

    backend_name = "redis"
    PREFIX = "c23:sess:"
    USER_PREFIX = "c23:user_sess:"

    def __init__(self, url: str):
        self.redis = RedisClient(url)

    @staticmethod
    def _hash(token: str) -> str:
        # Nunca se guarda el token en Redis: si alguien obtiene un dump de la
        # base de sesiones, no puede reutilizar los tokens robados.
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def _key(self, token_hash: str) -> str:
        return self.PREFIX + token_hash

    def _user_key(self, user_id) -> str:
        return f"{self.USER_PREFIX}{user_id}"

    def purge_expired(self) -> int:
        return 0  # Redis expira las claves solo (TTL).

    def create(self, user: dict) -> str:
        token = secrets.token_urlsafe(32)
        token_hash = self._hash(token)
        # created es la referencia para la duración absoluta; last_seen no
        # hace falta porque el TTL de Redis ya modela la inactividad.
        data = json.dumps({"user": dict(user), "created": time.time()})
        # El TTL inicial es el menor entre inactividad y duración máxima.
        ttl = min(_idle(), _max_age())
        self.redis.execute("SET", self._key(token_hash), data, "EX", ttl)
        # Índice inverso usuario → sesiones, con la misma vida máxima.
        self.redis.execute("SADD", self._user_key(user["id"]), token_hash)
        self.redis.execute("EXPIRE", self._user_key(user["id"]), _max_age())
        return token

    def get_user(self, token: Optional[str]) -> Optional[dict]:
        if not _valid_token(token):
            return None
        key = self._key(self._hash(token))
        try:
            raw = self.redis.execute("GET", key)
            if raw is None:
                return None
            session = json.loads(raw)
            # Redis renovó el TTL por inactividad, pero la sesión no puede
            # vivir más allá de SESSION_MAX_AGE_HOURS desde su creación.
            remaining = _max_age() - (time.time() - float(session.get("created", 0)))
            if remaining <= 0 or guest_expired(session.get("user")):
                self.redis.execute("DEL", key)
                return None
            # Renovar la inactividad sin superar la duración máxima.
            self.redis.execute("EXPIRE", key, max(1, int(min(_idle(), remaining))))
            return session["user"]
        except Exception as exc:
            # Si Redis no responde se rechaza la sesión (fail closed).
            print(f"[sessions] Error al leer la sesión en Redis: {exc}")
            return None

    def destroy(self, token: Optional[str]) -> bool:
        if not _valid_token(token):
            return False
        token_hash = self._hash(token)
        # Se lee antes de borrar para poder limpiar el índice del usuario.
        raw = self.redis.execute("GET", self._key(token_hash))
        removed = self.redis.execute("DEL", self._key(token_hash)) > 0
        if raw:
            try:
                user_id = json.loads(raw)["user"]["id"]
                self.redis.execute("SREM", self._user_key(user_id), token_hash)
            except (ValueError, KeyError, TypeError):
                pass
        return removed

    def update_user(self, user: dict) -> None:
        user_key = self._user_key(user["id"])
        for token_hash in self.redis.execute("SMEMBERS", user_key) or []:
            key = self._key(token_hash)
            raw = self.redis.execute("GET", key)
            if raw is None:
                # El set quedó con una referencia vieja: se limpia.
                self.redis.execute("SREM", user_key, token_hash)
                continue
            session = json.loads(raw)
            session["user"] = {**session["user"], **user}
            # KEEPTTL conserva el vencimiento; XX evita recrear una sesión
            # que expiró entre el GET y el SET.
            self.redis.execute("SET", key, json.dumps(session), "KEEPTTL", "XX")

    def invalidate_user(self, user_id: int, except_token: Optional[str] = None) -> int:
        user_key = self._user_key(user_id)
        # El token a conservar se compara hasheado, igual que en Redis.
        keep = self._hash(except_token) if _valid_token(except_token) else None
        removed = 0
        for token_hash in self.redis.execute("SMEMBERS", user_key) or []:
            if token_hash == keep:
                continue
            removed += self.redis.execute("DEL", self._key(token_hash))
            self.redis.execute("SREM", user_key, token_hash)
        return removed


def build_session_store():
    """Elige el almacén según la configuración: Redis si hay REDIS_URL."""
    if config.REDIS_URL:
        return RedisSessionStore(config.REDIS_URL)
    return MemorySessionStore()


# Instancia única importada por los handlers. Se construye al importar el
# módulo, cuando config ya leyó el .env.
sessions = build_session_store()

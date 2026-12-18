"""
Cliente Redis mínimo (protocolo RESP2) sin dependencias externas.

Solo implementa lo necesario para guardar sesiones: enviar comandos y leer
respuestas, con autenticación, selección de base y reconexión automática.
"""

import socket
import threading
from typing import Optional
from urllib.parse import unquote, urlparse


class RedisError(Exception):
    pass


class RedisClient:
    """Cliente sincrónico mínimo, pensado para usarse desde un pool de hilos.

    No implementa pipelining ni pub/sub: solo comandos request/response.
    """

    def __init__(self, url: str, timeout: float = 5.0):
        # redis://[:usuario]:clave@host:puerto/base. TLS (rediss://) no está
        # implementado: dentro de Docker Compose la red es interna.
        parsed = urlparse(url)
        if parsed.scheme != "redis":
            raise ValueError("REDIS_URL debe empezar con redis:// (TLS no soportado).")
        self.host = parsed.hostname or "localhost"
        self.port = parsed.port or 6379
        self.username = unquote(parsed.username) if parsed.username else None
        self.password = unquote(parsed.password) if parsed.password else None
        path = (parsed.path or "").strip("/")
        self.db = int(path) if path else 0
        self.timeout = timeout
        self._sock: Optional[socket.socket] = None
        self._reader = None
        self._lock = threading.Lock()

    # ----------------------------------------------------------------
    # Conexión
    # ----------------------------------------------------------------
    def _connect(self):
        # Cualquier conexión previa se cierra antes de abrir una nueva: el
        # cliente mantiene una sola conexión y la reutiliza.
        self.close()
        sock = socket.create_connection((self.host, self.port), timeout=self.timeout)
        # TCP_NODELAY evita el retardo de Nagle en comandos pequeños y
        # frecuentes (cada petición HTTP comprueba la sesión).
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self._sock = sock
        # makefile("rb") da readline() y read(n) con buffering propio.
        self._reader = sock.makefile("rb")
        # Handshake: AUTH (con ACL usuario+clave o solo clave) y SELECT de la
        # base lógica, en ese orden.
        if self.password:
            if self.username:
                self._send_and_read("AUTH", self.username, self.password)
            else:
                self._send_and_read("AUTH", self.password)
        if self.db:
            self._send_and_read("SELECT", self.db)

    def close(self):
        # Se cierran ambos objetos; los errores al cerrar se ignoran porque
        # la conexión ya podría estar rota.
        for obj in (self._reader, self._sock):
            try:
                if obj is not None:
                    obj.close()
            except OSError:
                pass
        self._sock = None
        self._reader = None

    # ----------------------------------------------------------------
    # Protocolo
    # ----------------------------------------------------------------
    @staticmethod
    def _encode(args) -> bytes:
        # Formato RESP2 de un comando: *<n>\r\n y por cada argumento
        # $<largo>\r\n<bytes>\r\n. Se codifica en UTF-8 (los tokens y el JSON
        # de sesión son ASCII/UTF-8).
        parts = [b"*%d\r\n" % len(args)]
        for arg in args:
            if isinstance(arg, bytes):
                data = arg
            else:
                data = str(arg).encode("utf-8")
            parts.append(b"$%d\r\n%s\r\n" % (len(data), data))
        return b"".join(parts)

    def _read_reply(self):
        # Cada respuesta empieza con un byte que indica el tipo:
        # + string simple, - error, : entero, $ bulk string, * array.
        line = self._reader.readline()
        if not line:
            raise ConnectionError("Redis cerró la conexión")
        kind, payload = line[:1], line[1:-2]
        if kind == b"+":
            return payload.decode("utf-8")
        if kind == b"-":
            raise RedisError(payload.decode("utf-8", errors="replace"))
        if kind == b":":
            return int(payload)
        if kind == b"$":
            length = int(payload)
            if length < 0:
                # Bulk string nulo (clave inexistente).
                return None
            # Se leen los datos más el CRLF final.
            data = self._reader.read(length + 2)
            return data[:-2].decode("utf-8")
        if kind == b"*":
            count = int(payload)
            if count < 0:
                # Array nulo.
                return None
            # Los arrays (SMEMBERS, etc.) se leen recursivamente.
            return [self._read_reply() for _ in range(count)]
        raise RedisError(f"Respuesta de Redis desconocida: {line!r}")

    def _send_and_read(self, *args):
        self._sock.sendall(self._encode(args))
        return self._read_reply()

    def execute(self, *args):
        """Ejecuta un comando. Reintenta una vez si la conexión se cortó."""
        # El lock hace al cliente seguro entre hilos: el backend lo usa desde
        # el executor (run_in_executor) y desde el event loop.
        with self._lock:
            for attempt in (1, 2):
                try:
                    if self._sock is None:
                        self._connect()
                    return self._send_and_read(*args)
                except (OSError, ConnectionError):
                    # Solo se reintentan errores de transporte; un error de
                    # Redis (RedisError) se propaga tal cual.
                    self.close()
                    if attempt == 2:
                        raise

    def ping(self) -> bool:
        """Comprueba conectividad al arrancar la API."""
        return self.execute("PING") == "PONG"

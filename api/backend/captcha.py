"""
Verificación anti-bot (captcha) de los formularios públicos: ingreso,
registro, invitados, pedidos de enlaces por mail y soporte.

Proveedores (``CAPTCHA_PROVIDER``):

- ``altcha`` (por defecto): captcha libre por prueba de trabajo. El desafío lo
  genera y lo verifica esta misma API: el navegador no se conecta a ningún
  tercero, no hay cookies ni rastreo y la persona no tiene que resolver nada
  (el widget calcula la respuesta solo, en menos de un segundo).
- ``turnstile``: Cloudflare Turnstile (servicio externo, no libre). Opcional.
- ``none``: sin captcha (desarrollo y pruebas).

Formato ALTCHA v2 (widget ``altcha`` 3.x, algoritmo ``SHA-256``): el servidor
elige un contador al azar, calcula ``clave = SHA-256(salt ‖ nonce ‖ contador)``
y publica los primeros bytes de la clave (``keyPrefix``) firmados con HMAC.
El navegador prueba contadores desde 0 hasta dar con el prefijo; el servidor
recalcula la clave con el contador que recibe. Cada desafío sirve una sola
vez y vence a los ``CAPTCHA_CHALLENGE_SECONDS``.
"""

import base64
import hashlib
import hmac
import json
import secrets
import threading
import time
from typing import Dict, Optional, Tuple

from backend import config

ALGORITHM = "SHA-256"
KEY_LENGTH = 32
PREFIX_BYTES = 16
# Rango del contador: el navegador hace en promedio ~25.000 SHA-256.
COUNTER_MIN, COUNTER_MAX = 5_000, 45_000

FAILED_MESSAGE = "No se pudo verificar que no sos un robot. Recargá la página y volvé a intentar."

# Desafíos ya usados (nonce → vencimiento). Con Valkey se guardan allí para
# que valga entre varias instancias de la API.
_used: Dict[str, float] = {}
_used_lock = threading.Lock()


def provider() -> str:
    return config.CAPTCHA_PROVIDER


def _secret() -> bytes:
    return config.CAPTCHA_SECRET.encode("utf-8")


def _canonical(parameters: Dict) -> str:
    # Igual que JSON.stringify(sortKeys(...)) del widget: claves ordenadas y
    # sin espacios. Los valores son ASCII (hex, números y el algoritmo).
    return json.dumps(parameters, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _derive(salt_hex: str, nonce_hex: str, counter: int, cost: int) -> bytes:
    key = bytes.fromhex(salt_hex) + bytes.fromhex(nonce_hex) + counter.to_bytes(4, "big")
    for _ in range(max(1, cost)):
        key = hashlib.sha256(key).digest()
    return key[:KEY_LENGTH]


def create_challenge() -> Dict:
    salt = secrets.token_hex(16)
    nonce = secrets.token_hex(16)
    counter = COUNTER_MIN + secrets.randbelow(COUNTER_MAX - COUNTER_MIN)
    derived = _derive(salt, nonce, counter, 1)
    parameters = {
        "algorithm": ALGORITHM,
        "cost": 1,
        "expiresAt": int(time.time()) + config.CAPTCHA_CHALLENGE_SECONDS,
        "keyLength": KEY_LENGTH,
        "keyPrefix": derived[:PREFIX_BYTES].hex(),
        "nonce": nonce,
        "salt": salt,
    }
    signature = hmac.new(_secret(), _canonical(parameters).encode(), hashlib.sha256).hexdigest()
    return {"parameters": parameters, "signature": signature}


def _mark_used(nonce: str, expires_at: int) -> bool:
    """Registra el desafío como usado; False si ya lo estaba."""
    ttl = max(1, int(expires_at - time.time()))
    try:
        from backend.sessions import sessions
        client = getattr(sessions, "redis", None)
    except Exception:
        client = None
    if client is not None:
        try:
            return client.execute("SET", f"c23:altcha:{nonce}", "1", "NX", "EX", str(ttl)) is not None
        except Exception:
            pass  # Sin Valkey se usa la memoria del proceso.
    now = time.time()
    with _used_lock:
        for key in [k for k, exp in _used.items() if exp < now]:
            del _used[key]
        if nonce in _used:
            return False
        _used[nonce] = expires_at
        return True


def verify_altcha(payload: Optional[str]) -> bool:
    if not payload or not isinstance(payload, str) or len(payload) > 4096:
        return False
    try:
        data = json.loads(base64.b64decode(payload, validate=True))
        challenge = data["challenge"]
        parameters = challenge["parameters"]
        signature = challenge["signature"]
        counter = int(data["solution"]["counter"])
        if not isinstance(parameters, dict) or not isinstance(signature, str):
            return False
        expected = hmac.new(_secret(), _canonical(parameters).encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, signature):
            return False
        if parameters.get("algorithm") != ALGORITHM or int(parameters.get("expiresAt", 0)) < time.time():
            return False
        if not 0 <= counter <= 0xFFFFFFFF:
            return False
        derived = _derive(parameters["salt"], parameters["nonce"], counter, int(parameters.get("cost", 1)))
        if not derived.hex().startswith(str(parameters["keyPrefix"]).lower()):
            return False
        return _mark_used(parameters["nonce"], int(parameters["expiresAt"]))
    except (ValueError, KeyError, TypeError, AttributeError):
        return False


def solve(challenge: Dict) -> str:
    """Resuelve un desafío como lo haría el navegador (pruebas)."""
    parameters = challenge["parameters"]
    prefix = bytes.fromhex(parameters["keyPrefix"])
    counter = 0
    while not _derive(parameters["salt"], parameters["nonce"], counter, parameters["cost"]).startswith(prefix):
        counter += 1
    payload = {"challenge": challenge, "solution": {"counter": counter, "derivedKey": "", "time": 0}}
    return base64.b64encode(json.dumps(payload).encode()).decode()


async def verify(token: Optional[str], remote_ip: str = "") -> Tuple[bool, str]:
    """Verifica la respuesta del captcha según el proveedor configurado."""
    if provider() == "altcha":
        return (True, "") if verify_altcha(token) else (False, FAILED_MESSAGE)
    if provider() == "turnstile":
        from backend.security import verify_turnstile
        return await verify_turnstile(token, remote_ip)
    return True, ""

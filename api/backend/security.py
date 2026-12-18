"""
Utilidades de seguridad:

- Hash de contraseñas con PBKDF2-SHA256 (con migración de hashes antiguos).
- Validación de la fortaleza de las contraseñas.
- Verificación de Cloudflare Turnstile.
- Bloqueo temporal por intentos fallidos de inicio de sesión.
- Validación de rutas de archivos de usuario.
"""

import hashlib
import hmac
import json
import math
import re
import secrets
import urllib.parse
from typing import Optional, Tuple

from tornado.httpclient import AsyncHTTPClient, HTTPRequest

from backend import config

# --------------------------------------------------------------------
# HASH DE CONTRASEÑAS
# --------------------------------------------------------------------
# Los hashes nuevos se guardan como "pbkdf2_sha256$<iteraciones>$<hex>".
# Los hashes antiguos (solo hex) usaban 100.000 iteraciones y se migran
# automáticamente al formato nuevo en el siguiente inicio de sesión exitoso.
PBKDF2_ITERATIONS = 600_000
LEGACY_PBKDF2_ITERATIONS = 100_000
HASH_PREFIX = "pbkdf2_sha256"


def _pbkdf2(password: str, salt: str, iterations: int) -> str:
    # PBKDF2-HMAC-SHA256 devuelto en hexadecimal. Es deliberadamente costoso:
    # el objetivo es que probar millones de contraseñas por segundo sea
    # inviable para un atacante que obtenga la base.
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations
    ).hex()


def hash_password(password: str, salt: Optional[str] = None) -> Tuple[str, str]:
    """Devuelve (hash_codificado, salt)."""
    # Salt aleatorio por usuario: dos contraseñas iguales producen hashes
    # distintos y las rainbow tables no sirven. El salt no es secreto y se
    # guarda junto al hash para poder recalcularlo.
    salt = salt or secrets.token_hex(16)
    digest = _pbkdf2(password, salt, PBKDF2_ITERATIONS)
    # Se incluye el algoritmo y las iteraciones en el propio hash para poder
    # subirlas en el futuro sin invalidar las contraseñas existentes.
    return f"{HASH_PREFIX}${PBKDF2_ITERATIONS}${digest}", salt


def _parse_hash(password_hash: str) -> Tuple[int, str]:
    # Formato nuevo: pbkdf2_sha256$<iteraciones>$<hex>.
    if password_hash.startswith(HASH_PREFIX + "$"):
        try:
            _, iterations, digest = password_hash.split("$", 2)
            return int(iterations), digest
        except ValueError:
            # Hash corrupto: se devuelve iterations=0 y verify_password lo
            # rechaza sin lanzar excepciones.
            return 0, ""
    # Formato legado (solo hex con 100k iteraciones): se sigue aceptando para
    # que los usuarios existentes puedan entrar y migrar su hash.
    return LEGACY_PBKDF2_ITERATIONS, password_hash


def verify_password(password: str, password_hash: str, salt: str) -> bool:
    # Rechazo temprano de entradas inválidas o absurdamente largas (evita
    # gastar CPU en un ataque de denegación de servicio).
    if not password_hash or not salt or len(password) > config.PASSWORD_MAX_LENGTH:
        return False
    iterations, expected = _parse_hash(password_hash)
    if iterations <= 0 or not expected:
        return False
    candidate = _pbkdf2(password, salt, iterations)
    # Comparación en tiempo constante: hmac.compare_digest no corta en el
    # primer byte distinto, así el tiempo no filtra el hash esperado.
    return hmac.compare_digest(candidate, expected)


def password_needs_rehash(password_hash: str) -> bool:
    """True si el hash quedó atrás respecto del costo actual."""
    iterations, _ = _parse_hash(password_hash)
    return iterations < PBKDF2_ITERATIONS


# Hash y salt de relleno para igualar el costo cuando el usuario no existe.
_DUMMY_SALT = secrets.token_hex(16)
_DUMMY_HASH = hash_password("dummy-password", _DUMMY_SALT)[0]


def burn_password_check(password: str) -> None:
    """Realiza un cálculo equivalente a verificar una contraseña.

    Se usa cuando el usuario no existe, para que el tiempo de respuesta no
    revele qué nombres de usuario están registrados.
    """
    verify_password(password or "x", _DUMMY_HASH, _DUMMY_SALT)


# --------------------------------------------------------------------
# FORTALEZA DE CONTRASEÑAS
# --------------------------------------------------------------------
COMMON_PASSWORDS = {
    "password", "password1", "password12", "password123", "password1234",
    "contraseña", "contrasena", "contrasena1", "contrasena123", "clave123",
    "12345678", "123456789", "1234567890", "12345678a", "a12345678",
    "qwerty123", "qwertyuiop", "abc12345", "abcd1234", "1q2w3e4r",
    "1qaz2wsx", "iloveyou1", "admin123", "admin1234", "administrador",
    "welcome1", "letmein1", "fundamentos1", "programacion1", "ide2026",
    "docente123", "alumno123", "estudiante1", "estudiante123",
}


def password_policy() -> dict:
    """Descripción de la política para el frontend."""
    return {
        "min_length": config.PASSWORD_MIN_LENGTH,
        "max_length": config.PASSWORD_MAX_LENGTH,
        "requires_letter": True,
        "requires_digit_or_symbol": True,
    }


def validate_password_strength(password: str, username: str = "", email: str = "") -> Optional[str]:
    """Devuelve un mensaje de error si la contraseña es débil, o None."""
    if not isinstance(password, str) or not password:
        return "La contraseña no puede estar vacía."

    # Límites de longitud: el mínimo viene de la política configurable; el
    # máximo evita que un atacante mande megabytes para hacer trabajar a
    # PBKDF2.
    min_len = config.PASSWORD_MIN_LENGTH
    if len(password) < min_len:
        return f"La contraseña debe tener al menos {min_len} caracteres."
    if len(password) > config.PASSWORD_MAX_LENGTH:
        return f"La contraseña no puede superar los {config.PASSWORD_MAX_LENGTH} caracteres."
    if password.strip() != password:
        return "La contraseña no puede empezar ni terminar con espacios."
    # Debe combinar letras (incluidas acentuadas) con al menos un carácter que
    # no sea letra: número, símbolo o espacio interior.
    if not re.search(r"[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]", password):
        return "La contraseña debe incluir al menos una letra."
    if not re.search(r"[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]", password):
        return "La contraseña debe combinar letras con números o símbolos."
    # Diversidad mínima: "aaaa1111" cumple largo y tipos pero es trivial.
    if len(set(password)) < 4:
        return "La contraseña tiene demasiados caracteres repetidos."

    # Lista negra de contraseñas típicas y datos del propio usuario. Son
    # controles de calidad, no reemplazan el hash lento.
    lowered = password.lower()
    if lowered in COMMON_PASSWORDS:
        return "La contraseña es demasiado común. Elegí otra."
    if username and len(username) >= 3 and username.lower() in lowered:
        return "La contraseña no puede contener el nombre de usuario."
    local_part = (email or "").split("@", 1)[0].lower()
    if local_part and len(local_part) >= 3 and local_part in lowered:
        return "La contraseña no puede contener tu correo electrónico."
    return None


def password_strength_score(password: str) -> int:
    """Puntaje aproximado de 0 (muy débil) a 4 (muy fuerte).

    Es solo orientativo; la validación real es validate_password_strength.
    """
    if not password:
        return 0
    # Se estima la entropía multiplicando el largo por el log2 del tamaño del
    # alfabeto potencial. Es una aproximación (no detecta "Password1!"), por
    # eso solo alimenta la barra de fortaleza del navegador.
    pool = 0
    if re.search(r"[a-z]", password):
        pool += 26
    if re.search(r"[A-Z]", password):
        pool += 26
    if re.search(r"[0-9]", password):
        pool += 10
    if re.search(r"[^A-Za-z0-9]", password):
        pool += 33
    entropy = len(password) * math.log2(pool or 1)
    if password.lower() in COMMON_PASSWORDS:
        return 0
    # Umbrales en bits: <28 muy débil, <36 débil, <60 aceptable, <80 buena.
    if entropy < 28:
        return 0
    if entropy < 36:
        return 1
    if entropy < 60:
        return 2
    if entropy < 80:
        return 3
    return 4


# --------------------------------------------------------------------
# CLOUDFLARE TURNSTILE
# --------------------------------------------------------------------
async def verify_turnstile(token: Optional[str], remote_ip: str = "") -> Tuple[bool, str]:
    """Valida el token de Turnstile contra la API de Cloudflare.

    Si Turnstile no está configurado (faltan las claves) la validación se
    omite y devuelve éxito, para no bloquear el desarrollo local ni los tests.
    """
    if not config.TURNSTILE_ENABLED:
        return True, ""

    # Validación local del token antes de salir a la red: debe ser un string
    # no vacío y de tamaño razonable (Cloudflare usa tokens de ~2 KB).
    if not token or not isinstance(token, str) or len(token) > 2048:
        return False, "Completá la verificación anti-bot antes de continuar."

    # Se envía el secreto y el token, más la IP cuando se conoce (Cloudflare
    # la usa para detectar abuso desde una misma oficina/NAT).
    form = {"secret": config.CLOUDFLARE_TURNSTILE_SECRET_KEY, "response": token}
    if remote_ip:
        form["remoteip"] = remote_ip

    # Timeouts cortos: si Cloudflare tarda, es mejor rechazar el login que
    # dejar cientos de peticiones colgadas.
    request = HTTPRequest(
        config.TURNSTILE_VERIFY_URL,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        body=urllib.parse.urlencode(form),
        connect_timeout=5,
        request_timeout=8,
    )
    try:
        # raise_error=False permite leer el cuerpo de respuestas 4xx, que es
        # donde Cloudflare explica el motivo del rechazo.
        response = await AsyncHTTPClient().fetch(request, raise_error=False)
        data = json.loads(response.body.decode("utf-8")) if response.body else {}
    except Exception as exc:  # Error de red: se rechaza (fail closed).
        # Fail closed deliberado: un atacante no puede desactivar el anti-bot
        # provocando un fallo de red.
        print(f"[security] Error al verificar Turnstile: {exc}")
        return False, "No se pudo validar la verificación anti-bot. Intentá nuevamente."

    # La API responde {"success": true|false, "error-codes": [...]}.
    if data.get("success"):
        return True, ""
    print(f"[security] Turnstile rechazado: {data.get('error-codes')}")
    return False, "La verificación anti-bot falló o expiró. Intentá nuevamente."


# --------------------------------------------------------------------
# BLOQUEO POR INTENTOS FALLIDOS
# --------------------------------------------------------------------
def _remaining_lockout(failure_ages: list, max_attempts: int, window_seconds: int) -> int:
    """Calcula los segundos de bloqueo restantes.

    ``failure_ages`` son las antigüedades (en segundos) de los intentos
    fallidos dentro de la ventana, ordenadas de más antiguo a más reciente.
    El bloqueo dura hasta que salgan de la ventana suficientes intentos como
    para quedar por debajo del máximo.
    """
    count = len(failure_ages)
    if count < max_attempts:
        return 0
    # Cuando el intento en la posición (count - max_attempts) salga de la
    # ventana, quedarán max_attempts - 1 fallos y se desbloquea.
    # Ejemplo: máximo 5 fallos y 6 registrados → se espera a que el más
    # antiguo de los 6 salga de la ventana para bajar a 5... y luego a 4.
    pivot_age = failure_ages[count - max_attempts]
    return max(1, int(math.ceil(window_seconds - pivot_age)))


def check_login_lockout(db, username: str, ip: str) -> int:
    """Devuelve los segundos de bloqueo restantes (0 si no hay bloqueo)."""
    window = config.AUTH_LOCKOUT_MINUTES * 60
    # Se aplican dos límites independientes y se toma el más restrictivo:
    # uno por cuenta (evita fuerza bruta dirigida) y otro por IP (evita que
    # un atacante pruebe muchas cuentas desde el mismo host). El de IP es
    # más alto porque un laboratorio comparte salida a internet (NAT).
    user_failures = db.recent_failed_logins_for_username(username, window) if username else []
    ip_failures = db.recent_failed_logins_for_ip(ip, window) if ip else []
    return max(
        _remaining_lockout(user_failures, config.AUTH_MAX_FAILED_ATTEMPTS, window),
        _remaining_lockout(ip_failures, config.AUTH_MAX_FAILED_ATTEMPTS_PER_IP, window),
    )


def format_wait(seconds: int) -> str:
    """Formatea segundos como "N min M s" para los mensajes al usuario."""
    minutes, secs = divmod(max(0, int(seconds)), 60)
    if minutes and secs:
        return f"{minutes} min {secs} s"
    if minutes:
        return f"{minutes} min"
    return f"{secs} s"


# --------------------------------------------------------------------
# RUTAS DE ARCHIVOS DE USUARIO
# --------------------------------------------------------------------
_PATH_SEGMENT_RE = re.compile(r"^[^\x00-\x1f\x7f\\/:*?\"<>|]+$")
MAX_PATH_LENGTH = 512
MAX_PATH_DEPTH = 16


def normalize_user_path(path, allow_empty: bool = False) -> Optional[str]:
    """Normaliza una ruta relativa del espacio del usuario.

    Devuelve None si la ruta es inválida: absoluta, con "..", con segmentos
    vacíos o con caracteres de control. Nunca permite salir de la raíz.
    """
    if not isinstance(path, str):
        return None
    if path.strip().startswith(("/", "~")):
        return None  # Rutas absolutas
    # Se descarta la barra final para que "a/b/" y "a/b" sean la misma entrada.
    clean = path.strip().rstrip("/")
    if not clean:
        return "" if allow_empty else None
    if len(clean) > MAX_PATH_LENGTH:
        return None
    # Límite de profundidad: evita árboles absurdos y rutas gigantes.
    parts = clean.split("/")
    if len(parts) > MAX_PATH_DEPTH:
        return None
    for part in parts:
        # ".." es el vector clásico de path traversal; "." y los segmentos
        # vacíos generan rutas ambiguas. Tampoco se permiten extremos con
        # espacios (dificultan el manejo posterior en la shell).
        if part in ("", ".", "..") or part != part.strip():
            return None
        # Lista blanca de caracteres por segmento: sin controles, barras,
        # dos puntos (rutas de Windows), comodines ni caracteres reservados.
        if not _PATH_SEGMENT_RE.match(part):
            return None
    return "/".join(parts)

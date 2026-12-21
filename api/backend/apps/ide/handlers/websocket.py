"""
WebSocket: compilación transparente de C23 y ejecución interactiva en PTY.

Medidas de aislamiento de los programas de los usuarios:

- La conexión exige una sesión válida; si no la hay se cierra con 4401.
- Solo se aceptan orígenes del mismo host (o los de ALLOWED_ORIGINS).
- Las rutas recibidas se validan para no poder escribir fuera del sandbox.
- GCC y el programa corren con un entorno limpio (sin secretos del servidor).
- Si el servidor corre como root, ambos se ejecutan con un UID sin
  privilegios propio de cada usuario (no ven archivos de otros estudiantes).
- Límites de CPU, memoria, procesos, archivos, tiempo y salida.
- Límite de ejecuciones simultáneas por usuario y global.
"""

import asyncio
import codecs
import fcntl
import json
import os
import pty
import re
import resource
import shutil
import signal
import struct
import subprocess
import tempfile
import termios
import time
from functools import partial
from typing import Dict, Optional, Tuple
from urllib.parse import urlparse

import tornado.ioloop
import tornado.websocket

from backend import config
from backend.apps.ide import capacity, netfilter
from backend.database import DatabaseBusy
from backend.platform.handlers.base import get_client_ip
from backend.security import normalize_user_path
from backend.sessions import sessions

WS_UNAUTHORIZED = 4401
# Demasiadas terminales (pestañas) abiertas por el mismo usuario.
WS_TOO_MANY = 4429
# La cuenta no tiene habilitada la app IDE Online C23.
WS_APP_DISABLED = 4403

OVERLOADED_MESSAGE = ("El sistema está sobrecargado en este momento. "
                      "Esperá unos segundos y volvé a ejecutar.")
# Detección de dependencias: solo interesan los #include "archivo.h" o <archivo.h>
# locales, no los del sistema (stdio.h, stdlib.h, ...).
INCLUDE_PATTERN = re.compile(r'#include\s+["<]([^">]+)[">]')
# Variables de entorno inocuas que sí se heredan (idioma y zona horaria).
PASSTHROUGH_ENV = ("LANG", "LC_ALL", "LC_MESSAGES", "LANGUAGE", "TZ")


def find_gcc() -> Optional[str]:
    """Busca gcc-14 (C23 completo) y cae a gcc si no está."""
    for candidate in ("gcc-14", "gcc"):
        if shutil.which(candidate):
            return candidate
    return None


GCC_BIN = find_gcc()


# El sandbox por UID solo puede aplicarse si el proceso corre como root (es
# el caso de Docker): root puede cambiar de UID antes de ejecutar GCC o el
# programa. Como usuario común no hay privilegios para hacerlo.
SANDBOX_ACTIVE = config.SANDBOX_ENABLED and os.geteuid() == 0
if config.SANDBOX_ENABLED and not SANDBOX_ACTIVE:
    print("[sandbox] El servidor no corre como root: los programas se ejecutan con el "
          "mismo usuario del servidor (aceptable solo en desarrollo).")


# Filtro de red (seccomp) para GCC y los programas. En Docker (sandbox
# activo) es obligatorio: si no se pudo armar, no se ejecuta nada.
NETWORK_FILTER_ON = config.SANDBOX_NETWORK_FILTER and netfilter.AVAILABLE
NETWORK_FILTER_REQUIRED = config.SANDBOX_NETWORK_FILTER and SANDBOX_ACTIVE
if config.SANDBOX_NETWORK_FILTER and not netfilter.AVAILABLE:
    print(f"[sandbox] ⚠ No se pudo armar el filtro de red (seccomp): {netfilter.error}. "
          + ("Las ejecuciones quedan deshabilitadas." if SANDBOX_ACTIVE
             else "Los programas tendrán red (aceptable solo en desarrollo)."))


def _lower_priority():
    """El programa del alumno cede CPU a la API y, si falta memoria, es lo
    primero que el kernel mata (no la API)."""
    try:
        os.nice(10)
    except OSError:
        pass
    try:
        with open("/proc/self/oom_score_adj", "w") as fp:
            fp.write("1000")
    except OSError:
        pass


def sandbox_ids(user_id: int) -> Optional[Tuple[int, int]]:
    """(uid, gid) sin privilegios propio del usuario, o None sin sandbox."""
    if not SANDBOX_ACTIVE:
        return None
    # Determinístico por usuario: el mismo alumno siempre usa el mismo UID,
    # lo que permite que RLIMIT_NPROC cuente solo sus procesos. El módulo
    # evita salir del rango configurado.
    uid = config.SANDBOX_UID_BASE + (int(user_id) % config.SANDBOX_UID_RANGE)
    return uid, uid


# El módulo termios no define IUTF8 en todas las versiones de Python; si falta,
# se usa el valor de Linux (asm-generic/termbits.h).
IUTF8 = getattr(termios, "IUTF8", 0o040000)


def enable_utf8_input(fd: int) -> None:
    """Activa IUTF8 en el PTY: el borrado de la edición de línea elimina el
    carácter completo (ñ, á ocupan 2 bytes) y no deja medio carácter."""
    try:
        attrs = termios.tcgetattr(fd)
        attrs[0] |= IUTF8
        termios.tcsetattr(fd, termios.TCSANOW, attrs)
    except (termios.error, OSError):
        pass


def sandbox_env(work_dir: str) -> Dict[str, str]:
    """Entorno mínimo para GCC y los programas: nunca hereda secretos."""
    # Lista blanca explícita: no se copia os.environ (que contiene
    # DATABASE_URL, COOKIE_SECRET, claves de Redis, etc.).
    env = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": work_dir,
        "TMPDIR": work_dir,
        "TERM": "xterm-256color",
    }
    for key in PASSTHROUGH_ENV:
        if key in os.environ:
            env[key] = os.environ[key]
    env.setdefault("LANG", "C.UTF-8")
    return env


def _set_limit(kind, value):
    # setrlimit puede fallar si el límite pedido supera el hard limit del
    # contenedor; se ignora para no romper la ejecución por un límite
    # opcional.
    try:
        resource.setrlimit(kind, (value, value))
    except (ValueError, OSError):
        pass


def compile_limits():
    """Límites del proceso GCC (se ejecuta en el hijo, antes de exec)."""
    _set_limit(resource.RLIMIT_CPU, config.COMPILE_TIMEOUT_SECONDS)
    # 1 GB de memoria virtual para el compilador.
    _set_limit(resource.RLIMIT_AS, 1024 * 1024 * 1024)
    # 64 MB de archivos de salida.
    _set_limit(resource.RLIMIT_FSIZE, 64 * 1024 * 1024)
    # Sin core dumps.
    _set_limit(resource.RLIMIT_CORE, 0)
    _lower_priority()
    # setsid crea una sesión/grupo nuevo: luego se puede matar todo el grupo
    # (os.killpg) sin afectar a la API.
    os.setsid()
    # GCC tampoco necesita red. Si el filtro falla, se lanza la excepción y
    # la compilación no arranca.
    if NETWORK_FILTER_ON:
        netfilter.apply()


def run_limits(sandboxed: bool, is_guest: bool = False):
    """Límites del programa del usuario (se ejecuta en el hijo, antes de exec)."""
    # Límites de recursos del kernel
    _set_limit(resource.RLIMIT_CPU, config.RUN_CPU_SECONDS)

    # Memoria RAM: invitados máximo 16 MB; estudiantes regulares RUN_MEMORY_MB (128 MB).
    mem_mb = 16 if is_guest else config.RUN_MEMORY_MB
    _set_limit(resource.RLIMIT_AS, mem_mb * 1024 * 1024)

    _set_limit(resource.RLIMIT_FSIZE, 5 * 1024 * 1024)
    _set_limit(resource.RLIMIT_CORE, 0)
    _set_limit(resource.RLIMIT_NOFILE, 64)
    if sandboxed:
        # RLIMIT_NPROC cuenta todos los procesos del UID: solo tiene sentido
        # con un UID dedicado al sandbox.
        _set_limit(resource.RLIMIT_NPROC, config.RUN_MAX_PROCESSES)
    _lower_priority()
    os.setsid()
    # Hacer que el PTY sea la terminal de control de la sesión.
    try:
        fcntl.ioctl(0, termios.TIOCSCTTY, 0)
        os.tcsetpgrp(0, os.getpgrp())
    except Exception:
        pass
    # Sin red: ni internet ni la base, Redis o la API del contenedor. Va al
    # final para que lo anterior no dependa de syscalls filtradas. Si falla,
    # el programa no se ejecuta.
    if NETWORK_FILTER_ON:
        netfilter.apply()


def sandbox_popen_kwargs(ids) -> dict:
    """Argumentos de Popen para cambiar al UID/GID del sandbox."""
    if ids is None:
        return {}
    uid, gid = ids
    # extra_groups vacío evita heredar grupos privilegiados (docker, sudo...).
    return {"user": uid, "group": gid, "extra_groups": []}


def chown_tree(path: str, ids) -> None:
    """Cambia el dueño del árbol temporal al UID del usuario del sandbox."""
    if ids is None:
        return
    uid, gid = ids
    # follow_symlinks=False: no se sigue un enlace simbólico que un alumno
    # pudiera haber dejado apuntando fuera del sandbox.
    for root, dirs, files in os.walk(path):
        os.chown(root, uid, gid)
        for name in dirs + files:
            os.chown(os.path.join(root, name), uid, gid, follow_symlinks=False)


def is_inside(path: str, root: str) -> bool:
    """True si ``path`` resuelto (realpath) está dentro de ``root``.

    realpath resuelve ".." y enlaces simbólicos, así que es la comprobación
    que impide que un include escape del directorio temporal.
    """
    real_root = os.path.realpath(root)
    real_path = os.path.realpath(path)
    return real_path == real_root or real_path.startswith(real_root + os.sep)


def find_c_dependencies(start_file: str, temp_dir: str):
    """Archivos .c a compilar según los #include reales (solo del sandbox)."""
    # Recorre los headers incluidos por el archivo activo y, por cada header
    # local, agrega el .c con el mismo nombre base. Así se compilan solo los
    # módulos realmente usados y se ignoran otros .c rotos de la carpeta.
    sources = {start_file}
    visited_headers = set()
    # BFS: cada elemento es un archivo cuyo contenido hay que inspeccionar.
    queue = [start_file]

    while queue:
        curr = queue.pop(0)
        try:
            with open(curr, "r", encoding="utf-8", errors="ignore") as fp:
                content = fp.read()
        except Exception:
            continue

        for match in INCLUDE_PATTERN.finditer(content):
            hdr = match.group(1)
            # utilidades.h se resuelve contra LIB_DIR; los headers absolutos
            # no son dependencias del proyecto.
            if hdr == "utilidades.h" or os.path.isabs(hdr):
                continue
            # Se busca el header junto al archivo actual y en la raíz del
            # proyecto temporal.
            for h_path in (os.path.join(os.path.dirname(curr), hdr), os.path.join(temp_dir, hdr)):
                h_path = os.path.normpath(h_path)
                # is_inside bloquea "../" y symlinks que salgan del sandbox.
                if not is_inside(h_path, temp_dir):
                    continue
                if os.path.isfile(h_path) and h_path not in visited_headers:
                    visited_headers.add(h_path)
                    queue.append(h_path)
                    # Convención del curso: modulo.h ↔ modulo.c
                    c_cand = os.path.splitext(h_path)[0] + ".c"
                    if os.path.isfile(c_cand) and c_cand not in sources:
                        sources.add(c_cand)
                        queue.append(c_cand)

    return sorted(sources)


def clamp_int(value, default: int, low: int, high: int) -> int:
    """Entero acotado al rango [low, high]; default si no es convertible.

    Se usa para cols/rows del terminal: un cliente malicioso no puede pedir
    dimensiones enormes que agoten memoria al reservar el PTY.
    """
    try:
        return max(low, min(int(value), high))
    except (TypeError, ValueError):
        return default


class CExecutionWebSocket(tornado.websocket.WebSocketHandler):
    # Handlers con una compilación o ejecución en curso.
    active_runs: set = set()
    # Todas las conexiones abiertas (para el límite por usuario y el panel
    # de estado del sistema).
    connections: set = set()

    # ----------------------------------------------------------------
    # Conexión y autenticación
    # ----------------------------------------------------------------
    def check_origin(self, origin):
        # Tornado llama a este método antes del handshake. Sin esta
        # comprobación, otro sitio podría abrir un WebSocket usando la cookie
        # del usuario (Cross-Site WebSocket Hijacking).
        if config.ALLOWED_ORIGINS:
            return origin.rstrip("/") in {o.rstrip("/") for o in config.ALLOWED_ORIGINS}
        # Solo el mismo host que sirve la página (evita el secuestro del
        # WebSocket desde otros sitios usando la cookie de la víctima).
        return urlparse(origin).netloc.lower() == self.request.host.lower()

    @property
    def db(self):
        return self.application.settings["db"]

    def initialize(self):
        # Estado por conexión. Se inicializa explícitamente para que
        # cleanup_process/on_close puedan llamarse aunque el handshake falle a
        # mitad de camino.
        self.process = None
        self.master_fd = None
        self.temp_dir = None
        self.timeout_handle = None
        self.user = None
        self.token = None
        self.output_bytes = 0
        # Decodifica la salida del PTY entre lecturas: un carácter de varios
        # bytes (ñ, á) puede quedar partido entre dos os.read().
        self.stdout_decoder = None
        self.loop = tornado.ioloop.IOLoop.current()
        # Bitácora de la ejecución en curso (execution_logs): id del registro,
        # fase ("compiling" / "running") y momento de inicio del programa.
        self.exec_log_id = None
        self.exec_phase = None
        self.run_started = None

    def _request_token(self) -> Optional[str]:
        # El navegador no puede poner cabeceras Authorization en un WebSocket,
        # por eso se acepta ?token=... (y, como respaldo, la cookie firmada).
        token = self.get_argument("token", None)
        if token:
            return token
        auth_header = self.request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            return auth_header[7:].strip() or None
        cookie = self.get_signed_cookie(config.SESSION_COOKIE_NAME, max_age_days=2)
        return cookie.decode("utf-8") if cookie else None

    def open(self):
        # Autenticación del handshake: sin sesión válida se cierra con 4401
        # (código propio de la app, fuera del rango estándar 1000-4999 de uso
        # general, para que el frontend lo distinga).
        self.token = self._request_token()
        self.user = sessions.get_user(self.token)
        if not self.user:
            print(f"[ws] Conexión rechazada sin sesión válida desde {get_client_ip(self.request)}")
            self.close(WS_UNAUTHORIZED, "Unauthorized")
            return
        if not self.db.user_has_app(self.user, "ide"):
            # La cuenta no tiene habilitado el IDE (user_apps).
            self.close(WS_APP_DISABLED, "App no habilitada")
            return

        same_user = sum(1 for h in self.connections if h.user and h.user["id"] == self.user["id"])
        if same_user >= config.MAX_WS_PER_USER:
            capacity.record_overload("websockets")
            self.close(WS_TOO_MANY, "Demasiadas terminales abiertas")
            return
        self.connections.add(self)

        self.send_json({
            "type": "connected",
            "message": f"Conectado como {self.user['username']}. Listo para compilar C23."
        })

    def session_still_valid(self) -> bool:
        """La sesión puede cerrarse (logout, cambio de contraseña) con el
        WebSocket abierto: se verifica en cada mensaje."""
        # No alcanza con validar en open(): una sesión puede invalidarse
        # mientras el socket sigue abierto (reset por docente, logout).
        user = sessions.get_user(self.token)
        if not user:
            self.cleanup_process(reason="unauthorized")
            self.close(WS_UNAUTHORIZED, "Unauthorized")
            return False
        # Se refresca el usuario por si cambió el rol/nombre.
        self.user = user
        return True

    def send_json(self, data):
        # write_message puede fallar si el cliente cerró entre dos mensajes;
        # no es un error fatal para el servidor.
        try:
            self.write_message(json.dumps(data))
        except tornado.websocket.WebSocketClosedError:
            pass

    # ----------------------------------------------------------------
    # Mensajes
    # ----------------------------------------------------------------
    async def on_message(self, message):
        # Cada mensaje revalida la sesión. Además, un JSON inválido, un tipo
        # que no sea objeto o una acción desconocida se ignoran sin romper el
        # socket.
        if not self.user or not self.session_still_valid():
            return
        try:
            payload = json.loads(message)
        except (json.JSONDecodeError, TypeError):
            return
        if not isinstance(payload, dict):
            return

        action = payload.get("action") or payload.get("type")

        if action == "run":
            dirty_files = payload.get("dirty_files") or payload.get("dirty_buffers")
            shared_student_id = payload.get("shared_student_id")
            if shared_student_id is not None:
                try:
                    shared_student_id = int(shared_student_id)
                except (TypeError, ValueError):
                    shared_student_id = None
            code = payload.get("code", "")
            active_file = payload.get("active_file") or payload.get("file") or "main.c"
            # El device_id del invitado sale de la sesión, nunca del mensaje:
            # el cupo se cuenta por código y dispositivo.

            try:
                await self.handle_run(
                    active_file,
                    code if isinstance(code, str) else "",
                    clamp_int(payload.get("cols"), 80, 10, 300),
                    clamp_int(payload.get("rows"), 24, 5, 200),
                    use_saved_version=bool(payload.get("use_saved_version", False)),
                    auto_save=bool(payload.get("auto_save", True)),
                    dirty_files=dirty_files if isinstance(dirty_files, dict) else {},
                    shared_student_id=shared_student_id,
                )
            except DatabaseBusy:
                print("[sobrecarga] WebSocket run: pool de la base agotado")
                self.send_overloaded()
                self.cleanup_process()

        elif action in ("stdin", "input"):
            data = payload.get("data", "")
            if isinstance(data, str):
                self.handle_stdin(data[:4096])

        elif action in ("interrupt", "kill"):
            self.handle_interrupt()

        elif action == "resize":
            self.handle_resize(
                clamp_int(payload.get("cols"), 80, 10, 300),
                clamp_int(payload.get("rows"), 24, 5, 200),
            )

        elif action == "stop":
            # Si había un programa vivo, cleanup_process envía "exit". Si se
            # detiene durante la compilación (o no había nada corriendo), no
            # hay proceso al que avisar: se manda un status para que la UI no
            # quede bloqueada en "Compilando..." / "Deteniendo...".
            had_process = self.process is not None
            was_active = had_process or self.temp_dir is not None
            self.cleanup_process(reason="stopped_by_user")
            if was_active and not had_process:
                self.send_json({"type": "status", "status": "idle", "message": "Detenido"})

    def send_overloaded(self):
        """Rechazo por capacidad: el frontend lo muestra en la terminal (no
        como error de compilación) y como aviso general."""
        self.send_json({"type": "overloaded", "message": OVERLOADED_MESSAGE})

    def compile_error(self, text: str):
        """Atajo para enviar un error de compilación/validación al cliente."""
        self.send_json({"type": "compile_error", "output": text, "error_count": 1, "warning_count": 0})

    def _acquire_run_slot(self) -> bool:
        """Reserva un lugar en los límites de ejecución concurrente."""
        # Límite por usuario: evita que un alumno abra varias pestañas y
        # sature la máquina con compilaciones/ejecuciones propias.
        user_runs = sum(1 for h in self.active_runs if h.user and h.user["id"] == self.user["id"])
        if user_runs >= config.MAX_CONCURRENT_RUNS_PER_USER:
            self.compile_error("Ya tenés un programa en ejecución. Detenelo antes de iniciar otro.\n")
            return False
        # Límite global del servidor: protege a todos los usuarios.
        if len(self.active_runs) >= config.MAX_CONCURRENT_RUNS:
            capacity.record_overload("runs")
            self.send_overloaded()
            return False
        # active_runs es un atributo de clase compartido por todas las
        # conexiones; se guarda la instancia del handler.
        self.active_runs.add(self)
        return True

    def _release_run_slot(self):
        # discard es idempotente: cleanup_process puede llamarse más de una
        # vez sin liberar dos veces el cupo.
        self.active_runs.discard(self)

    async def handle_run(self, active_file, current_code, cols, rows, use_saved_version=False,
                         auto_save=True, dirty_files=None, shared_student_id=None):
        # Si había una ejecución anterior en esta conexión, se corta: una
        # terminal y una ejecución por usuario.
        self.cleanup_process(reason="restarted")

        if GCC_BIN is None:
            self.compile_error("No hay un compilador GCC disponible en el servidor.\n")
            return
        if NETWORK_FILTER_REQUIRED and not NETWORK_FILTER_ON:
            # Falla cerrado: sin aislamiento de red no se ejecuta código ajeno.
            self.compile_error("La ejecución está deshabilitada: el servidor no pudo aislar la red "
                               "de los programas. Avisale al administrador.\n")
            return

        # Normalización de la ruta activa: la misma regla que en la API
        # (sin "..", sin absolutas).
        active_file = normalize_user_path(active_file)
        if active_file is None:
            self.compile_error("Ruta de archivo inválida.\n")
            return

        is_guest = self.user.get("role") == "guest"
        if is_guest:
            # Límite de 1000 líneas para invitados
            lines_count = current_code.count("\n") + 1
            if lines_count > 1000:
                self.compile_error(f"Límite de líneas excedido para invitados (máx 1000, actual: {lines_count}).\n")
                return

            # Cupo de ejecuciones por código y dispositivo. Se cuenta en
            # execution_logs (no en la sesión ni en esta conexión): refrescar,
            # abrir otra pestaña, reconectar o volver a entrar no lo reinicia.
            used = self.db.guest_executions_used(self.user)
            if used >= config.GUEST_MAX_EXECUTIONS:
                self.send_json({"type": "guest_quota", "remaining_executions": 0})
                self.compile_error(
                    f"Alcanzaste el límite de {config.GUEST_MAX_EXECUTIONS} ejecuciones "
                    "de este código de invitado.\n"
                )
                return

        if len(current_code.encode("utf-8")) > config.MAX_FILE_SIZE_KB * 1024:
            self.compile_error(f"El archivo supera el tamaño máximo de {config.MAX_FILE_SIZE_KB} KB.\n")
            return

        source_user_id = self.user["id"]

        if shared_student_id is not None:
            # Los docentes pueden compilar y ejecutar archivos compartidos por
            # estudiantes de sus cursos, pero nunca modificarlos.
            # El archivo y el UID del sandbox son los del ESTUDIANTE, no los
            # del docente: el programa corre con los permisos del alumno.
            if self.user.get("role") != "teacher":
                self.compile_error("Solo los docentes pueden ejecutar archivos compartidos.\n")
                return

            shared_info = self.db.get_shared_file_for_teacher(self.user["id"], shared_student_id, active_file)
            if not shared_info:
                self.compile_error("El archivo no está compartido con vos o el estudiante no "
                                   "pertenece a tus cursos.\n")
                return

            source_user_id = shared_student_id
            active_file = shared_info["path"]
            code_to_compile = shared_info["content"]
            user_files = self.db.list_files(source_user_id)
            # El docente no puede inyectar buffers: se compila exactamente lo
            # que el alumno tiene guardado/compartido.
            dirty_contents = {}
        else:
            # Dos modos de ejecución: el borrador que está en pantalla o la
            # última versión guardada (sin sobrescribir el archivo).
            if use_saved_version:
                db_file = self.db.get_file(self.user["id"], active_file)
                code_to_compile = db_file["content"] if db_file else current_code
            else:
                code_to_compile = current_code
                # Si el autoguardado está habilitado, guardar al compilar.
                if auto_save:
                    existing = self.db.get_file(self.user["id"], active_file)
                    if existing is None or not existing["is_folder"]:
                        self.db.save_file(self.user["id"], active_file, current_code, is_folder=False)

            user_files = self.db.list_files(self.user["id"])

            # Buffers sin guardar de otros archivos abiertos: solo rutas que
            # pertenezcan al usuario.
            # Esto permite compilar dependencias #include con el contenido
            # actual de otras pestañas, sin escribirlas en la base.
            valid_paths = {f["path"] for f in user_files if not f["is_folder"]}
            dirty_contents = {
                rel_path: content
                for rel_path, content in (dirty_files or {}).items()
                if rel_path in valid_paths and isinstance(content, str)
                and len(content) <= config.MAX_FILE_SIZE_KB * 1024
            }

        # El cupo se toma después de validar todo y antes de crear el
        # directorio temporal/compilar.
        if not self._acquire_run_slot():
            return

        # Registro de la ejecución (todas las cuentas). Se crea antes de
        # compilar para que cuente en el cupo de invitados aunque la
        # compilación falle o se detenga.
        self.exec_phase = "compiling"
        try:
            self.exec_log_id = self.db.start_execution(
                self.user, active_file, code_to_compile, get_client_ip(self.request)
            )
        except Exception as log_exc:
            self.exec_log_id = None
            print(f"[ws] Error al registrar la ejecución: {log_exc}")
        if is_guest:
            used = self.db.guest_executions_used(self.user)
            self.send_json({
                "type": "guest_quota",
                "remaining_executions": max(0, config.GUEST_MAX_EXECUTIONS - used),
            })
        if shared_student_id is not None:
            self.log_teacher_action("teacher.run_shared", active_file, {"student_id": source_user_id})

        self.send_json({"type": "status", "status": "compiling",
                        "message": f"Compilando {active_file} con C23..."})

        # Reconstruir el árbol de archivos en un directorio temporal. Para
        # archivos compartidos se usan los archivos y el UID del estudiante.
        # El directorio se crea con permisos del servidor y luego se cambia
        # el dueño al UID del sandbox (chown_tree).
        run_ids = sandbox_ids(source_user_id)
        self.temp_dir = tempfile.mkdtemp(prefix=f"c23_u{source_user_id}_")
        try:
            for f in user_files:
                rel_path = normalize_user_path(f["path"])
                if rel_path is None:
                    continue  # Ruta inválida heredada de versiones anteriores.
                # os.path.join con una ruta ya normalizada no puede escapar
                # del temp_dir.
                abs_item_path = os.path.join(self.temp_dir, rel_path)
                if f["is_folder"]:
                    os.makedirs(abs_item_path, exist_ok=True)
                    continue
                os.makedirs(os.path.dirname(abs_item_path), exist_ok=True)
                # Prioridad de contenido: archivo activo > buffer sucio >
                # versión guardada en la base.
                if rel_path == active_file:
                    content = code_to_compile
                else:
                    content = dirty_contents.get(rel_path, f["content"])
                with open(abs_item_path, "w", encoding="utf-8") as fp:
                    fp.write(content)

            # Si el archivo activo no estaba en la base (por ejemplo, un
            # borrador nuevo), se crea igual para poder compilarlo.
            active_abs = os.path.join(self.temp_dir, active_file)
            if not os.path.exists(active_abs):
                os.makedirs(os.path.dirname(active_abs), exist_ok=True)
                with open(active_abs, "w", encoding="utf-8") as fp:
                    fp.write(code_to_compile)
            chown_tree(self.temp_dir, run_ids)
        except OSError as exc:
            print(f"[ws] Error al preparar el sandbox: {exc}")
            self.log_compile("failed", "No se pudo preparar el entorno de compilación.")
            self.compile_error("No se pudo preparar el entorno de compilación.\n")
            self.cleanup_process()
            return

        target_dir = os.path.dirname(active_abs)
        # El binario se guarda fuera del árbol del alumno y nunca se muestra
        # en el explorador.
        bin_file = os.path.join(self.temp_dir, "ejecutable_c23")
        source_files = find_c_dependencies(active_abs, self.temp_dir)

        # -I LIB_DIR: utilidades.h desde cualquier subcarpeta.
        # -I temp_dir: headers de la raíz del proyecto.
        # -I target_dir: headers locales en la carpeta del archivo.
        # -std=gnu23: C23 + extensiones GNU que usa el curso.
        # utilidades.o va enlazado siempre; -lm para matemática.
        # --wrap=free,--wrap=realloc: todo free/realloc del programa pasa por
        # utilidades, que conoce los strings de leer_string (se liberan solos
        # al terminar). Así no hay doble liberación aunque se libere uno desde
        # un archivo que no incluye utilidades.h o con un puntero a función.
        compile_cmd = [
            GCC_BIN, "-Wall", "-g", "-std=gnu23", "-D_USE_MATH_DEFINES",
            f"-I{config.LIB_DIR}", f"-I{self.temp_dir}", f"-I{target_dir}",
            *source_files,
            str(config.LIB_DIR / "utilidades.o"),
            "-o", bin_file, "-lm", "-Wl,--wrap=free,--wrap=realloc",
        ]

        def clean_paths(text):
            # Los mensajes de GCC incluyen rutas absolutas /tmp/c23_u...:
            # se ocultan para no filtrar la estructura del servidor y para
            # que el alumno vea rutas relativas limpias.
            if not text:
                return ""
            prefix = self.temp_dir.rstrip("/") + "/"
            return text.replace(prefix, "").replace(self.temp_dir, "")

        # Cola de compilación: compilar es lo que más CPU usa, así que hay un
        # máximo simultáneo; el resto espera un rato en lugar de rechazarse.
        if capacity.compile_gate.must_wait():
            self.send_json({"type": "status", "status": "compiling",
                            "message": "En cola para compilar (servidor con mucha demanda)..."})
        if not await capacity.compile_gate.acquire(config.COMPILE_QUEUE_TIMEOUT_SECONDS):
            capacity.record_overload("compile_queue")
            self.log_compile("failed", "Cola de compilación llena (sistema sobrecargado).")
            self.send_overloaded()
            self.cleanup_process()
            return
        try:
            await self._compile_and_run(compile_cmd, target_dir, run_ids, bin_file, clean_paths,
                                        cols, rows, is_guest)
        finally:
            await capacity.compile_gate.release()

    async def _compile_and_run(self, compile_cmd, target_dir, run_ids, bin_file, clean_paths,
                               cols, rows, is_guest):
        if self.temp_dir is None:
            # La conexión se cerró mientras esperaba en la cola.
            return
        try:
            # create_subprocess_exec (no shell) evita inyección de comandos:
            # los argumentos se pasan como lista.
            proc_comp = await asyncio.create_subprocess_exec(
                *compile_cmd,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=target_dir,
                env=sandbox_env(self.temp_dir),
                preexec_fn=compile_limits,
                **sandbox_popen_kwargs(run_ids),
            )
            try:
                # Tiempo de pared: si GCC se cuelga, se mata el grupo entero.
                stdout, stderr = await asyncio.wait_for(
                    proc_comp.communicate(), timeout=config.COMPILE_TIMEOUT_SECONDS
                )
            except asyncio.TimeoutError:
                try:
                    os.killpg(proc_comp.pid, signal.SIGKILL)
                except Exception:
                    proc_comp.kill()
                await proc_comp.wait()
                message = f"La compilación superó el tiempo máximo ({config.COMPILE_TIMEOUT_SECONDS}s).\n"
                self.log_compile("timeout", message)
                self.compile_error(message)
                self.cleanup_process()
                return
        except Exception as exc:
            print(f"[ws] Fallo al invocar GCC: {exc}")
            self.log_compile("failed", "Fallo al invocar el compilador.")
            self.compile_error("Fallo al invocar el compilador.\n")
            self.cleanup_process()
            return

        if self.temp_dir is None:
            # La conexión se cerró durante la compilación.
            return

        max_output = 256 * 1024
        # Se recorta la salida a 256 KB y se decodifica tolerando bytes
        # inválidos (un error de GCC podría traer cualquier cosa).
        comp_stdout = clean_paths(stdout[:max_output].decode("utf-8", errors="replace"))
        comp_stderr = clean_paths(stderr[:max_output].decode("utf-8", errors="replace"))
        # Los diagnósticos de GCC siguen el formato "archivo:linea: error:".
        error_count = comp_stderr.count(": error:")
        warning_count = comp_stderr.count(": warning:")

        # Bitácora: resultado de gcc (salida completa, recortada a 256 KB).
        self.log_compile(
            "ok" if proc_comp.returncode == 0 else "error",
            comp_stderr or comp_stdout or "",
            max(1, error_count) if proc_comp.returncode != 0 else 0,
            warning_count,
        )

        if proc_comp.returncode != 0:
            self.send_json({
                "type": "compile_error",
                "output": comp_stderr or comp_stdout or "Error de compilación.",
                "error_count": max(1, error_count),
                "warning_count": warning_count,
            })
            self.cleanup_process()
            return

        self.send_json({
            "type": "compile_success",
            "warnings": comp_stderr if comp_stderr.strip() else None,
            "error_count": 0,
            "warning_count": warning_count,
            "message": "Compilación exitosa.",
        })

        # Ejecutar en pseudo-terminal (PTY)
        # El PTY es lo que permite programas interactivos (scanf, getchar,
        # ncurses) y que Ctrl+C se comporte como en una terminal real.
        self.send_json({"type": "status", "status": "running", "message": "Ejecutando programa..."})
        self.output_bytes = 0

        # La duración incluye el arranque del proceso.
        self.exec_phase = "running"
        self.run_started = time.monotonic()
        try:
            master_fd, slave_fd = pty.openpty()
            self.master_fd = master_fd
            self.set_terminal_size(master_fd, cols, rows)
            enable_utf8_input(slave_fd)
            self.stdout_decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
            # El extremo maestro se pone en no bloqueante: on_pty_read no debe
            # frenar el event loop si no hay datos.
            flags = fcntl.fcntl(master_fd, fcntl.F_GETFL)
            fcntl.fcntl(master_fd, fcntl.F_SETFL, flags | os.O_NONBLOCK)

            try:
                # El hijo usa el slave del PTY como stdin/stdout/stderr. Se
                # cierra el slave en el padre para que el EOF se propague.
                self.process = subprocess.Popen(
                    [bin_file],
                    stdin=slave_fd,
                    stdout=slave_fd,
                    stderr=slave_fd,
                    cwd=target_dir,
                    env=sandbox_env(self.temp_dir),
                    preexec_fn=partial(run_limits, run_ids is not None, is_guest),
                    close_fds=True,
                    **sandbox_popen_kwargs(run_ids),
                )
            finally:
                os.close(slave_fd)

            # Lectura asincrónica del PTY y temporizador de tiempo máximo.
            self.loop.add_handler(self.master_fd, self.on_pty_read, tornado.ioloop.IOLoop.READ)
            self.timeout_handle = self.loop.call_later(config.RUN_TIMEOUT_SECONDS, self.on_execution_timeout)

        except Exception as exc:
            print(f"[ws] Error al iniciar ejecución: {exc}")
            self.send_json({"type": "error", "message": "Error al iniciar la ejecución interactiva."})
            self.cleanup_process()

    # ----------------------------------------------------------------
    # Terminal
    # ----------------------------------------------------------------
    def set_terminal_size(self, fd, cols, rows):
        # struct winsize: filas, columnas, píxeles X, píxeles Y (estos últimos
        # en 0 porque el navegador no informa tamaño de celda).
        try:
            winsize = struct.pack("HHHH", rows, cols, 0, 0)
            fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)
        except Exception:
            pass

    def on_pty_read(self, fd, events):
        # Callback del IOLoop cuando el PTY tiene datos para leer.
        try:
            data = os.read(fd, 4096)
        except BlockingIOError:
            # No hay datos en este instante (modo no bloqueante).
            return
        except OSError:
            # El slave se cerró: puede ser EOF o error; se comprueba el hijo.
            self.check_process_exit()
            return

        if not data:
            self.check_process_exit()
            return

        # Se acumula el total para cortar programas que imprimen sin parar.
        self.output_bytes += len(data)
        text = self.stdout_decoder.decode(data)
        if text:
            self.send_json({"type": "stdout", "data": text})
        if self.output_bytes > config.RUN_MAX_OUTPUT_KB * 1024:
            self.send_json({
                "type": "stdout",
                "data": f"\r\n\x1b[31;1m[Salida demasiado extensa (más de {config.RUN_MAX_OUTPUT_KB} KB). "
                        "Programa detenido.]\x1b[0m\r\n",
            })
            self.cleanup_process(reason="output_limit")

    def check_process_exit(self):
        # poll() None significa que sigue vivo. Se reintenta una vez a los
        # 50 ms porque el PTY puede entregar el EOF antes de que el proceso
        # sea cosechado (returncode todavía None).
        if self.process:
            if self.process.poll() is not None:
                self.cleanup_process(reason=f"exit_code_{self.process.returncode}")
            else:
                self.loop.call_later(0.05, self.delayed_check_exit)

    def delayed_check_exit(self):
        if self.process and self.process.poll() is not None:
            self.cleanup_process(reason=f"exit_code_{self.process.returncode}")

    def handle_stdin(self, data):
        # La entrada se escribe en el maestro del PTY, como si el usuario
        # tecleara en la terminal.
        if self.master_fd is not None:
            try:
                os.write(self.master_fd, data.encode("utf-8"))
            except Exception:
                self.send_json({"type": "error", "message": "Error de terminal al enviar la entrada."})

    def handle_interrupt(self):
        """Interrumpe el programa en ejecución como un Ctrl+C real."""
        if self.process is None or self.process.poll() is not None:
            return
        try:
            # SIGINT a todo el grupo (no solo al proceso principal) para
            # cortar también a los hijos que haya lanzado.
            os.killpg(os.getpgid(self.process.pid), signal.SIGINT)
            return
        except Exception:
            pass
        # Respaldo si el grupo ya no existe.
        try:
            self.process.send_signal(signal.SIGINT)
        except Exception:
            pass

    def handle_resize(self, cols, rows):
        if self.master_fd is not None:
            self.set_terminal_size(self.master_fd, cols, rows)

    def on_execution_timeout(self):
        # Tiempo máximo de ejecución: se avisa con un mensaje en rojo y se
        # limpia todo. El límite de CPU del kernel actúa antes si el proceso
        # consume CPU sin producir salida.
        self.send_json({
            "type": "stdout",
            "data": f"\r\n\x1b[31;1m[Tiempo de ejecución excedido ({config.RUN_TIMEOUT_SECONDS}s). "
                    "Detenido.]\x1b[0m\r\n",
        })
        self.cleanup_process(reason="timeout")

    def cleanup_process(self, reason=None):
        # Idempotente: se llama al terminar, al reiniciar, al desconectarse y
        # ante errores. Cada recurso se libera solo si existe.
        if self.timeout_handle:
            try:
                self.loop.remove_timeout(self.timeout_handle)
            except Exception:
                pass
            self.timeout_handle = None

        if self.master_fd is not None:
            try:
                self.loop.remove_handler(self.master_fd)
            except Exception:
                pass
            # Bytes de un carácter que quedó incompleto al final de la salida.
            if self.stdout_decoder is not None:
                rest = self.stdout_decoder.decode(b"", final=True)
                self.stdout_decoder = None
                if rest:
                    self.send_json({"type": "stdout", "data": rest})
            try:
                os.close(self.master_fd)
            except Exception:
                pass
            self.master_fd = None

        if self.process is not None:
            # Primero SIGTERM al grupo y, si no muere en 200 ms, SIGKILL.
            try:
                pgid = os.getpgid(self.process.pid)
                os.killpg(pgid, signal.SIGTERM)
                self.loop.call_later(0.2, self.force_kill_pgid, pgid)
            except Exception:
                try:
                    self.process.kill()
                except Exception:
                    pass

            return_code = self.process.poll()
            self.process = None

            # Un programa terminado por Ctrl+C (SIGINT) o por Detener
            # (SIGTERM) se informa como detenido por el usuario.
            if (
                reason
                and reason.startswith("exit_code_")
                and return_code is not None
                and return_code < 0
                and -return_code in (signal.SIGINT, signal.SIGTERM)
            ):
                reason = "stopped_by_user"

            self.log_run_end(reason, return_code)

            # No se envía "exit" cuando la ejecución se reinicia o la sesión
            # ya no es válida: el frontend ya sabe que terminó.
            if reason not in ("restarted", "unauthorized"):
                self.send_json({
                    "type": "exit",
                    "reason": reason,
                    "code": return_code if return_code is not None else 0,
                })

        # Cortada antes de ejecutar (Detener durante la compilación, cierre
        # de la pestaña...): se cierra el registro con el motivo.
        if self.exec_log_id is not None:
            self.log_run_end(reason or "aborted", None)

        # El directorio temporal guarda el código y el binario: se borra
        # siempre, incluso si hubo error.
        if self.temp_dir:
            shutil.rmtree(self.temp_dir, ignore_errors=True)
            self.temp_dir = None

        # Libera el cupo de ejecución concurrente.
        self._release_run_slot()

    # ----------------------------------------------------------------
    # Bitácora de ejecuciones (execution_logs) y acciones
    # ----------------------------------------------------------------
    def log_compile(self, status: str, output: str = "", errors: int = 0, warnings: int = 0):
        """Guarda el resultado de gcc. Si no compiló, el registro se cierra."""
        if self.exec_log_id is None:
            return
        try:
            self.db.finish_compile(self.exec_log_id, status, output, errors, warnings)
        except Exception as exc:
            print(f"[ws] Error al registrar la compilación: {exc}")
        if status != "ok":
            self.exec_log_id = None
            self.exec_phase = None

    def log_run_end(self, reason: Optional[str], return_code: Optional[int]):
        """Cierra el registro con el motivo, el código de salida y la duración."""
        if self.exec_log_id is None:
            return
        log_id, phase, started = self.exec_log_id, self.exec_phase, self.run_started
        self.exec_log_id = None
        self.exec_phase = None
        self.run_started = None
        end_reason = reason or "aborted"
        exit_code = return_code
        if end_reason.startswith("exit_code_"):
            end_reason = "finished"
        duration_ms = int((time.monotonic() - started) * 1000) if started and phase == "running" else None
        try:
            self.db.finish_execution(log_id, end_reason, exit_code, duration_ms)
        except Exception as exc:
            print(f"[ws] Error al registrar el fin de la ejecución: {exc}")

    def log_teacher_action(self, action: str, target: str, details: dict):
        try:
            self.db.record_action(
                self.user, action, target, details,
                get_client_ip(self.request), (self.request.headers.get("User-Agent", "") or "")[:512],
            )
        except Exception as exc:
            print(f"[ws] Error al registrar {action}: {exc}")

    def force_kill_pgid(self, pgid):
        # Último recurso para procesos que ignoran SIGTERM.
        try:
            os.killpg(pgid, signal.SIGKILL)
        except Exception:
            pass

    def on_close(self):
        # Si el navegador cierra la pestaña o se corta la red, no debe quedar
        # ni el proceso ni el directorio temporal.
        self.cleanup_process(reason="disconnected")
        self.connections.discard(self)

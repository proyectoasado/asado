"""
Filtro seccomp que deja sin red a GCC y a los programas de los estudiantes.

Antes se intentaba con ``unshare(CLONE_NEWNET)``, que necesita
CAP_SYS_ADMIN: en el contenedor fallaba y el error se ignoraba, así que los
programas podían conectarse a PostgreSQL, Redis, la API e internet.

seccomp no necesita privilegios: un proceso puede restringirse a sí mismo
(con PR_SET_NO_NEW_PRIVS) y el filtro lo heredan todos sus hijos y no se
puede quitar. El filtro:

- ``socket()`` con cualquier familia que no sea AF_UNIX → EACCES. Sin
  socket de red no hay connect, bind ni sendto posibles. AF_UNIX queda
  permitido (algunas bibliotecas lo usan) y en el contenedor no hay sockets
  Unix de servicios.
- ``io_uring_*`` → EPERM (otra vía para operar con sockets).

El programa BPF se arma una sola vez en el proceso de la API con libseccomp
(que resuelve los números de syscall de la arquitectura) y se exporta. En el
hijo, entre fork y exec, solo se llaman dos ``prctl`` con datos ya
preparados.

Si el filtro no se puede armar y el sandbox está activo, no se ejecuta nada
(ver ``CExecutionWebSocket``): falla cerrado.
"""

import ctypes
import ctypes.util
import errno
import os
from typing import Optional

PR_SET_NO_NEW_PRIVS = 38
PR_SET_SECCOMP = 22
SECCOMP_MODE_FILTER = 2

SCMP_ACT_ALLOW = 0x7FFF0000
AF_UNIX = 1
SCMP_CMP_NE = 1


def _scmp_act_errno(code: int) -> int:
    return 0x00050000 | (code & 0x0000FFFF)


class _ScmpArgCmp(ctypes.Structure):
    _fields_ = [
        ("arg", ctypes.c_uint),
        ("op", ctypes.c_int),
        ("datum_a", ctypes.c_uint64),
        ("datum_b", ctypes.c_uint64),
    ]


class _SockFprog(ctypes.Structure):
    _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]


# Se conservan referencias para que el buffer no se libere.
_program: Optional[_SockFprog] = None
_program_buffer = None
_libc = None
error: Optional[str] = None


def _build() -> None:
    global _program, _program_buffer, _libc
    lib_name = ctypes.util.find_library("seccomp") or "libseccomp.so.2"
    lib = ctypes.CDLL(lib_name, use_errno=True)
    lib.seccomp_init.restype = ctypes.c_void_p
    lib.seccomp_init.argtypes = [ctypes.c_uint32]
    lib.seccomp_syscall_resolve_name.restype = ctypes.c_int
    lib.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    lib.seccomp_rule_add_array.restype = ctypes.c_int
    lib.seccomp_rule_add_array.argtypes = [
        ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint, ctypes.POINTER(_ScmpArgCmp)]
    lib.seccomp_export_bpf.restype = ctypes.c_int
    lib.seccomp_export_bpf.argtypes = [ctypes.c_void_p, ctypes.c_int]
    lib.seccomp_release.argtypes = [ctypes.c_void_p]

    ctx = lib.seccomp_init(SCMP_ACT_ALLOW)
    if not ctx:
        raise OSError("seccomp_init falló")
    try:
        def rule(name: str, action: int, *conditions: _ScmpArgCmp) -> None:
            nr = lib.seccomp_syscall_resolve_name(name.encode())
            if nr < 0:
                return  # La syscall no existe en esta arquitectura.
            array = (_ScmpArgCmp * len(conditions))(*conditions) if conditions else None
            rc = lib.seccomp_rule_add_array(ctx, action, nr, len(conditions), array)
            if rc < 0:
                raise OSError(-rc, f"seccomp_rule_add({name}) falló")

        rule("socket", _scmp_act_errno(errno.EACCES), _ScmpArgCmp(0, SCMP_CMP_NE, AF_UNIX, 0))
        for name in ("io_uring_setup", "io_uring_enter", "io_uring_register"):
            rule(name, _scmp_act_errno(errno.EPERM))

        fd = os.memfd_create("c23-seccomp")
        try:
            rc = lib.seccomp_export_bpf(ctx, fd)
            if rc < 0:
                raise OSError(-rc, "seccomp_export_bpf falló")
            size = os.lseek(fd, 0, os.SEEK_END)
            os.lseek(fd, 0, os.SEEK_SET)
            data = b""
            while len(data) < size:
                chunk = os.read(fd, size - len(data))
                if not chunk:
                    break
                data += chunk
        finally:
            os.close(fd)
    finally:
        lib.seccomp_release(ctx)

    if not data or len(data) % 8:
        raise OSError("programa BPF inválido")
    _program_buffer = ctypes.create_string_buffer(data, len(data))
    _program = _SockFprog(len(data) // 8, ctypes.cast(_program_buffer, ctypes.c_void_p))
    _libc = ctypes.CDLL(None, use_errno=True)
    _libc.prctl.restype = ctypes.c_int
    _libc.prctl.argtypes = [ctypes.c_int, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong]


try:
    _build()
except Exception as exc:  # pragma: no cover - depende del sistema
    error = str(exc) or exc.__class__.__name__

AVAILABLE = _program is not None


def apply() -> None:
    """Carga el filtro en el proceso actual (se llama en el hijo, antes de
    exec). Lanza OSError si no se puede: el Popen falla y no se ejecuta."""
    if _program is None:
        raise OSError(f"Filtro de red no disponible: {error}")
    if _libc.prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "PR_SET_NO_NEW_PRIVS falló")
    if _libc.prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, ctypes.addressof(_program), 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "PR_SET_SECCOMP falló")

"""
Capacidad y estado del servidor.

- ``compile_gate``: limita las compilaciones simultáneas (lo que más CPU
  consume) con una cola corta en lugar de rechazar de entrada.
- ``record_overload``: contadores de rechazos por sobrecarga, para el panel
  "Estado del sistema".
- ``host_metrics``: CPU, memoria, procesos y /tmp del contenedor (cgroup v2),
  con valores de respaldo fuera de Docker.
"""

import asyncio
import os
import shutil
import time
from typing import Dict, Optional

from backend import config

STARTED_AT = time.time()

# Rechazos por sobrecarga desde que arrancó la API.
OVERLOADS: Dict[str, int] = {"runs": 0, "compile_queue": 0, "db_pool": 0, "websockets": 0}
_last_overload: Dict[str, float] = {}


def record_overload(kind: str) -> None:
    OVERLOADS[kind] = OVERLOADS.get(kind, 0) + 1
    _last_overload[kind] = time.time()


def last_overload() -> Optional[float]:
    return max(_last_overload.values()) if _last_overload else None


def _read(path: str) -> Optional[str]:
    try:
        with open(path, encoding="utf-8") as fp:
            return fp.read().strip()
    except OSError:
        return None


def available_cpus() -> float:
    """Núcleos disponibles para el contenedor (límite de cgroup si lo hay)."""
    cpu_max = _read("/sys/fs/cgroup/cpu.max")
    if cpu_max:
        quota, _, period = cpu_max.partition(" ")
        if quota != "max" and period:
            try:
                return max(0.1, int(quota) / int(period))
            except ValueError:
                pass
    try:
        return float(len(os.sched_getaffinity(0)))
    except (AttributeError, OSError):
        return float(os.cpu_count() or 1)


def compile_limit() -> int:
    if config.MAX_CONCURRENT_COMPILES > 0:
        return config.MAX_CONCURRENT_COMPILES
    return max(2, int(available_cpus() * 2))


class CompileGate:
    """Semáforo con cola para las compilaciones (un solo event loop)."""

    def __init__(self):
        self.active = 0
        self.waiting = 0
        self._cond: Optional[asyncio.Condition] = None

    def _condition(self) -> asyncio.Condition:
        if self._cond is None:
            self._cond = asyncio.Condition()
        return self._cond

    def must_wait(self) -> bool:
        return self.active >= compile_limit()

    async def acquire(self, timeout: float) -> bool:
        cond = self._condition()
        async with cond:
            self.waiting += 1
            try:
                await asyncio.wait_for(cond.wait_for(lambda: self.active < compile_limit()), timeout)
            except asyncio.TimeoutError:
                return False
            finally:
                self.waiting -= 1
            self.active += 1
            return True

    async def release(self) -> None:
        cond = self._condition()
        async with cond:
            self.active = max(0, self.active - 1)
            cond.notify(1)


compile_gate = CompileGate()


def _int_or_none(value: Optional[str]) -> Optional[int]:
    if value is None or value == "max":
        return None
    try:
        return int(value)
    except ValueError:
        return None


def host_metrics() -> Dict:
    """Métricas del contenedor de la API (o del equipo, fuera de Docker)."""
    try:
        load1, load5, load15 = os.getloadavg()
    except OSError:
        load1 = load5 = load15 = None

    mem_current = _int_or_none(_read("/sys/fs/cgroup/memory.current"))
    mem_max = _int_or_none(_read("/sys/fs/cgroup/memory.max"))
    if mem_current is None:
        meminfo = _read("/proc/meminfo") or ""
        values = {}
        for line in meminfo.splitlines():
            key, _, rest = line.partition(":")
            values[key] = int(rest.split()[0]) * 1024 if rest.split() else 0
        if values:
            mem_max = values.get("MemTotal")
            mem_current = (mem_max or 0) - values.get("MemAvailable", 0)

    rss = None
    status = _read("/proc/self/status") or ""
    for line in status.splitlines():
        if line.startswith("VmRSS:"):
            rss = int(line.split()[1]) * 1024

    tmp = None
    try:
        usage = shutil.disk_usage("/tmp")
        tmp = {"used": usage.used, "total": usage.total}
    except OSError:
        pass

    return {
        "cpus": round(available_cpus(), 2),
        # La carga (loadavg) es la de todo el equipo, aun dentro de Docker:
        # se compara con los núcleos del equipo, no con los del contenedor.
        "host_cpus": os.cpu_count() or 1,
        "load": [load1, load5, load15],
        "memory": {"used": mem_current, "limit": mem_max},
        "api_rss": rss,
        "pids": {
            "current": _int_or_none(_read("/sys/fs/cgroup/pids.current")),
            "limit": _int_or_none(_read("/sys/fs/cgroup/pids.max")),
        },
        "tmp": tmp,
    }

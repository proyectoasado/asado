"""
Estado del sistema para el panel de administración (``GET /api/admin/system``).

Muestra el uso actual frente a cada límite (programas vivos, compilaciones,
terminales, conexiones a la base, memoria, procesos, /tmp), los rechazos por
sobrecarga desde que arrancó la API y si el sandbox está aislando la red.
También, el estado y la versión de los backends de las apps del gateway.
"""

import asyncio
import datetime
import json
import time

from backend import config
from backend.apps.ide import capacity, netfilter
from backend.platform.apps import backend_apps
from backend.platform.handlers.admin import AdminBaseHandler
from backend.platform.handlers.gateway import fetch_signed
from backend.apps.ide.handlers.websocket import (
    NETWORK_FILTER_ON,
    NETWORK_FILTER_REQUIRED,
    SANDBOX_ACTIVE,
    CExecutionWebSocket,
)
from backend.sessions import sessions
from backend.version import __version__

# Cuánto tiempo un rechazo por sobrecarga mantiene el estado "sobrecargado".
RECENT_OVERLOAD_SECONDS = 300


def _ratio(used, limit):
    return (used / limit) if used is not None and limit else 0.0


class AdminSystemHandler(AdminBaseHandler):
    async def get(self):
        runs = CExecutionWebSocket.active_runs
        running = sum(1 for h in runs if h.process is not None)
        connections = CExecutionWebSocket.connections
        users = {h.user["id"] for h in connections if h.user}
        gate = capacity.compile_gate
        host = capacity.host_metrics()
        database = await self.run_blocking(self._database_metrics)
        redis = self._redis_metrics()
        app_backends = await self._app_backends()

        metrics = {
            "runs": {"active": len(runs), "running": running, "compiling": len(runs) - running,
                     "limit": config.MAX_CONCURRENT_RUNS},
            "compiles": {"active": gate.active, "queued": gate.waiting, "limit": capacity.compile_limit(),
                         "queue_timeout": config.COMPILE_QUEUE_TIMEOUT_SECONDS},
            "websockets": {"connections": len(connections), "users": len(users),
                           "per_user_limit": config.MAX_WS_PER_USER,
                           "ping_seconds": config.WS_PING_INTERVAL_SECONDS},
            "db_pool": {"in_use": self.db.pool_in_use(), "limit": config.DB_POOL_MAX,
                        "timeout": config.DB_POOL_TIMEOUT_SECONDS, "threads": config.API_THREADS},
            "database": database,
            "redis": redis,
            "host": host,
        }

        last = capacity.last_overload()
        recent = last is not None and time.time() - last < RECENT_OVERLOAD_SECONDS
        warnings = []
        if recent:
            warnings.append("Hubo rechazos por sobrecarga en los últimos 5 minutos.")
        if gate.waiting:
            warnings.append(f"{gate.waiting} compilación(es) esperando en cola.")
        checks = [
            ("Programas vivos", _ratio(len(runs), config.MAX_CONCURRENT_RUNS)),
            ("Conexiones a la base", _ratio(metrics["db_pool"]["in_use"], config.DB_POOL_MAX)),
            ("Memoria del contenedor", _ratio(host["memory"]["used"], host["memory"]["limit"])),
            ("Procesos del contenedor", _ratio(host["pids"]["current"], host["pids"]["limit"])),
            ("/tmp", _ratio((host["tmp"] or {}).get("used"), (host["tmp"] or {}).get("total"))),
        ]
        for label, value in checks:
            if value >= 0.85:
                warnings.append(f"{label} al {round(value * 100)} % del límite.")
        if host["load"][0] is not None and host["load"][0] > host["host_cpus"] * 1.5:
            warnings.append(f"Carga del equipo alta ({host['load'][0]:.1f} con {host['host_cpus']} núcleos).")
        for backend in app_backends:
            if not backend["ok"]:
                warnings.append(f"La aplicación {backend['name']} no responde: {backend['error']}")
        if NETWORK_FILTER_REQUIRED and not NETWORK_FILTER_ON:
            warnings.append("El filtro de red del sandbox no está activo: las ejecuciones están deshabilitadas.")

        if recent or gate.waiting or any(v >= 1 for _, v in checks):
            level = "sobrecargado"
        elif warnings:
            level = "exigido"
        else:
            level = "normal"

        self.write({
            "status": "ok",
            "level": level,
            "warnings": warnings,
            "version": __version__,
            "app_backends": app_backends,
            "uptime_seconds": int(time.time() - capacity.STARTED_AT),
            "metrics": metrics,
            "overloads": {**capacity.OVERLOADS, "last_at": last,
                          # La misma fecha, en la zona de la plataforma.
                          "last_at_local": str(datetime.datetime.fromtimestamp(last, config.TZINFO))
                          if last else None},
            "sandbox": {
                "uid_isolation": SANDBOX_ACTIVE,
                "network_filter": NETWORK_FILTER_ON,
                "network_filter_error": netfilter.error,
            },
            "limits": {
                "run_timeout": config.RUN_TIMEOUT_SECONDS,
                "run_cpu_seconds": config.RUN_CPU_SECONDS,
                "run_memory_mb": config.RUN_MEMORY_MB,
                "guest_memory_mb": 16,
                "run_max_processes": config.RUN_MAX_PROCESSES,
                "compile_timeout": config.COMPILE_TIMEOUT_SECONDS,
                "max_body_mb": config.MAX_BODY_SIZE_MB,
            },
        })

    async def _app_backends(self):
        """GET /health y /version de cada backend de app (contrato del
        gateway), en paralelo y con poco tiempo de espera."""

        async def probe(app):
            result = {"id": app["id"], "name": app["name"], "ok": False, "version": None,
                      "contract": None, "error": ""}
            if not config.APP_GATEWAY_SECRET:
                result["error"] = "falta APP_GATEWAY_SECRET"
                return result
            try:
                health, version = await asyncio.gather(
                    fetch_signed(app, "GET", "/health", timeout=3),
                    fetch_signed(app, "GET", "/version", timeout=3),
                )
                result["ok"] = health.code == 200
                if not result["ok"]:
                    result["error"] = f"/health respondió {health.code}"
                if version.code == 200:
                    data = json.loads(version.body or b"{}")
                    result["version"] = data.get("version")
                    result["upstream"] = data.get("upstream")
                    result["contract"] = data.get("contract")
                    # Opcional: bases que usa la app (motor, versión, servidor).
                    if isinstance(data.get("databases"), list):
                        result["databases"] = data["databases"][:20]
            except Exception as exc:
                result["error"] = str(exc)[:200] or exc.__class__.__name__
            return result

        return list(await asyncio.gather(*(probe(app) for app in backend_apps())))

    def _database_metrics(self):
        try:
            with self.db.connection() as conn:
                cur = conn.cursor()
                cur.execute("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()")
                connections = cur.fetchone()[0]
                cur.execute("SHOW max_connections")
                max_connections = int(cur.fetchone()[0])
                cur.execute("SELECT pg_database_size(current_database())")
                size = cur.fetchone()[0]
            return {"connections": connections, "max_connections": max_connections, "size": size}
        except Exception as exc:
            return {"error": str(exc)[:200]}

    def _redis_metrics(self):
        client = getattr(sessions, "redis", None)
        if client is None:
            return None
        try:
            values = {}
            for section in ("memory", "clients"):
                raw = client.execute("INFO", section)
                text = raw.decode() if isinstance(raw, bytes) else str(raw)
                for line in text.splitlines():
                    key, _, value = line.partition(":")
                    values[key.strip()] = value.strip()
            return {
                "used_memory": int(values.get("used_memory", 0)),
                "max_memory": int(values.get("maxmemory", 0)) or None,
                "clients": int(values.get("connected_clients", 0)),
            }
        except Exception as exc:
            return {"error": str(exc)[:200]}

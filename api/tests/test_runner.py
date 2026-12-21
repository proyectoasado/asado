#!/usr/bin/env python3
"""
Suite de validación automatizada para:
- Autenticación (alumno1, alumno2) y aislamiento entre usuarios
- Árbol de archivos y carpetas (creación en subcarpetas)
- Compilación transparente en subcarpetas con utilidades.h
- Recreación de plantillas
- Ejecución interactiva PTY por WebSocket
- Roles, cursos, inscripciones y compartición de archivos con docentes
- Seguridad: WebSocket sin sesión (4401), fortaleza de contraseñas, bloqueo
  por intentos fallidos y validación de rutas
"""

import os
import sys
import json
import time
import asyncio
import threading
import urllib.request
import urllib.parse
import urllib.error
import websockets

import socket
import re
import datetime
import zoneinfo

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

def get_free_port(start=8888):
    for port in range(start, start + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(('127.0.0.1', port)) != 0:
                return port
    return start

PORT = int(os.environ.get("PORT", 0)) or get_free_port()
SPAWN_SERVER = "--spawn-server" in sys.argv or "-s" in sys.argv

if SPAWN_SERVER:
    # Servidor embebido con configuración de pruebas. Se define antes de
    # importar el backend para que el .env local no influya.
    # TEST_DATABASE_URL debe apuntar a una base PostgreSQL DESCARTABLE: se
    # borra por completo al empezar (ver scripts/pruebas.sh).
    TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "")
    if not TEST_DATABASE_URL:
        sys.exit("Definí TEST_DATABASE_URL con una base PostgreSQL descartable "
                 "(o ejecutá ./scripts/pruebas.sh, que crea una temporal con Docker).")
    import psycopg2
    with psycopg2.connect(TEST_DATABASE_URL) as _conn, _conn.cursor() as _cur:
        _cur.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    os.environ["DATABASE_URL"] = TEST_DATABASE_URL
    # El esquema lo crean las migraciones de dbmate, igual que en producción.
    import subprocess
    subprocess.run([os.path.join(ROOT_DIR, "db", "dbmate.sh"), "--wait", "--no-dump-schema", "up"],
                   check=True)
    os.environ["SEED_DEMO_USERS"] = "true"
    os.environ["CLOUDFLARE_TURNSTILE_SITE_KEY"] = ""
    os.environ["CLOUDFLARE_TURNSTILE_SECRET_KEY"] = ""
    os.environ["CAPTCHA_PROVIDER"] = "none"
    os.environ["AUTH_MAX_FAILED_ATTEMPTS"] = "5"
    os.environ["AUTH_MAX_FAILED_ATTEMPTS_PER_IP"] = "1000"
    os.environ["AUTH_LOCKOUT_MINUTES"] = "15"
    os.environ["PASSWORD_MIN_LENGTH"] = "8"
    os.environ["ALLOW_REGISTRATION"] = "true"
    # Sin enlace al código fuente (valor por defecto).
    os.environ["SOURCE_CODE_URL"] = ""
    os.environ["REGISTRATION_CONTACT_EMAIL"] = "codigos@ejemplo.edu"
    os.environ["TIMEZONE"] = "America/Argentina/Buenos_Aires"
    os.environ["SANDBOX_ENABLED"] = "true"
    # Pampero SQL real (lo levanta scripts/pruebas.sh): prueba 24. Cupo de
    # invitado chico para probarlo entero.
    if os.environ.get("TEST_PAMPERO_SQL_URL"):
        os.environ["PAMPERO_SQL_API_URL"] = os.environ["TEST_PAMPERO_SQL_URL"]
        os.environ["PAMPERO_SQL_GUEST_MAX_QUERIES"] = "4"
    # Visualizador Algoritmos y Estructuras real (scripts/pruebas.sh): prueba 25.
    if os.environ.get("TEST_VISUALIZADOR_AE_URL"):
        os.environ["VISUALIZADOR_AE_API_URL"] = os.environ["TEST_VISUALIZADOR_AE_URL"]
        os.environ["VISUALIZADOR_AE_GUEST_MAX_SAVES"] = "3"
    # Gateway de apps: secreto de pruebas y tiempo máximo corto (prueba 23).
    os.environ["APP_GATEWAY_SECRET"] = "secreto-de-pruebas-del-gateway"
    os.environ["APP_GATEWAY_TIMEOUT_SECONDS"] = "2"
    os.environ["APP_GATEWAY_RATE_PER_MINUTE"] = "1000"
    # Sesiones en memoria salvo que se indique un Redis de pruebas.
    os.environ["REDIS_URL"] = os.environ.get("TEST_REDIS_URL", "")

EMBEDDED_APP = None
# Con apps del gateway desplegadas, el catálogo las incluye.
WITH_PAMPERO = bool(os.environ.get("TEST_PAMPERO_SQL_URL"))
WITH_VISUALIZADOR = bool(os.environ.get("TEST_VISUALIZADOR_AE_URL"))


def with_gateway_apps(apps, enabled=False):
    """Apps esperadas en el catálogo: suma las del gateway desplegadas."""
    out = dict(apps)
    if WITH_PAMPERO:
        out["pampero-sql"] = enabled
    if WITH_VISUALIZADOR:
        out["visualizador-ae"] = enabled
    return out

def start_embedded_server():
    global EMBEDDED_APP
    import tornado.ioloop
    from server import make_app
    asyncio.set_event_loop(asyncio.new_event_loop())
    app = EMBEDDED_APP = make_app()
    app.listen(PORT, address="127.0.0.1")
    tornado.ioloop.IOLoop.current().start()

def http_json(method, path, body=None, token=None):
    url = f"http://127.0.0.1:{PORT}{path}"
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode("utf-8") if body else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode("utf-8"))

async def wait_for_server(port, timeout=5.0):
    start = time.time()
    while time.time() - start < timeout:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                if s.connect_ex(('127.0.0.1', port)) == 0:
                    return True
        except Exception:
            pass
        await asyncio.sleep(0.1)
    return False

def start_fake_app_backend(secret):
    """Backend de app de prueba: verifica la firma del gateway como lo haría
    uno real y devuelve lo que recibió."""
    import http.server
    from backend.platform import gateway as gw

    received = {}

    class FakeBackend(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _reply(self, status, payload, content_type="application/json", extra=None):
            body = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            for name, value in (extra or {}).items():
                self.send_header(name, value)
            self.end_headers()
            self.wfile.write(body)

        def _handle(self):
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else b""
            if not gw.verify(secret, self.command, self.path, self.headers, body):
                return self._reply(401, {"error": "sin firma del gateway"})
            route = self.path.split("?")[0]
            received["last"] = {"path": self.path, "method": self.command, "body": body.decode("utf-8"),
                                "headers": {k.lower(): v for k, v in self.headers.items()}}
            if route == "/health":
                return self._reply(200, {"status": "ok"})
            if route == "/version":
                return self._reply(200, {"version": "0.0.1", "contract": "1", "upstream": "prueba@abc1234"})
            if route == "/lento":
                time.sleep(4)
                return self._reply(200, {"ok": True})
            if route == "/html":
                return self._reply(200, b"<script>alert(1)</script>", "text/html")
            if route == "/falla":
                return self._reply(500, {"error": "falla de la app"})
            return self._reply(200, {"ok": True, "route": route},
                               extra={"Set-Cookie": "app=1", "X-Interno": "no-debe-salir"})

        do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = _handle

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeBackend)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, received


async def test_gateway(token_admin, expect_error):
    from backend import config as cfg
    from backend.platform import apps as apps_mod
    from backend.platform import gateway as gw

    def raw(method, path, body=None, token=None, headers=None):
        """Como http_json, pero devuelve estado, cabeceras y cuerpo."""
        req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", method=method,
                                     data=json.dumps(body).encode("utf-8") if body is not None else None,
                                     headers={"Content-Type": "application/json", **(headers or {})})
        if token:
            req.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(req) as resp:
                return resp.status, resp.headers, resp.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()

    secret = cfg.APP_GATEWAY_SECRET
    server, received = start_fake_app_backend(secret)
    backend_url = f"http://127.0.0.1:{server.server_address[1]}"
    app_id = "prueba-gw"
    apps_mod.APPS[app_id] = {
        "id": app_id, "name": "App de prueba del gateway", "path": "/prueba-gw",
        "description": "Solo para la suite.", "guest": True, "platform_feature": False,
        "guest_max_uses": 3, "guest_usage_label": "consultas",
        "backend_url": backend_url, "guest_usage_routes": [("POST", "/query")],
    }
    apps_mod.ACCOUNT_APPS.append(app_id)
    base = f"/api/apps/{app_id}"
    try:
        # 23.1 La firma: el backend rechaza lo que no viene del gateway.
        body = b'{"sql": "SELECT 1"}'
        signed = gw.signed_headers(secret, "POST", "/query?x=1", body, {"id": 7, "username": "u", "role": "student"}, "r1")
        assert gw.verify(secret, "POST", "/query?x=1", signed, body)
        assert not gw.verify(secret, "POST", "/query?x=1", signed, b'{"sql": "DROP"}')
        assert not gw.verify(secret, "POST", "/query?x=2", signed, body)
        assert not gw.verify("otro-secreto", "POST", "/query?x=1", signed, body)
        assert not gw.verify(secret, "POST", "/query?x=1", {**signed, gw.H_ROLE: "admin"}, body)
        old = gw.signed_headers(secret, "GET", "/echo", b"", None, "r2", now=time.time() - 120)
        assert not gw.verify(secret, "GET", "/echo", old, b"")
        direct = urllib.request.Request(backend_url + "/echo", headers={"X-Asado-User": "admin", "X-Asado-Role": "admin"})
        try:
            urllib.request.urlopen(direct)
            raise AssertionError("El backend aceptó una petición sin firma.")
        except urllib.error.HTTPError as e:
            assert e.code == 401
        print("   [OK] Firma HMAC: cuerpo, ruta, rol, secreto y hora alterados se rechazan; sin firma, 401.")

        # 23.2 Acceso: app inexistente o sin backend, sin sesión y sin la app habilitada.
        assert raw("GET", "/api/apps/no-existe/echo", token=token_admin)[0] == 404
        assert raw("GET", "/api/apps/ide/echo", token=token_admin)[0] == 404
        assert raw("GET", f"{base}/echo")[0] == 401
        http_json("POST", "/api/admin/users", {"username": "gw_est", "email": "gw_est@test.com",
                                               "password": "Fuerte#2026x", "role": "student"}, token=token_admin)
        tok = http_json("POST", "/api/auth/login", {"username": "gw_est", "password": "Fuerte#2026x"})["token"]
        status, _, data = raw("GET", f"{base}/echo", token=tok)
        assert status == 403 and json.loads(data).get("app_disabled") is True
        gw_user = http_json("GET", "/api/admin/users?q=gw_est", token=token_admin)["users"][0]
        http_json("PUT", "/api/admin/users/apps", {"user_id": gw_user["id"], "app": app_id, "enabled": True},
                  token=token_admin)
        print("   [OK] App inexistente o sin backend (404), sin sesión (401) y sin la app habilitada (403).")

        # 23.3 Reenvío: identidad firmada, cabeceras filtradas en los dos sentidos.
        status, headers, data = raw("POST", f"{base}/echo?a=1&b=dos", {"x": 1}, token=tok,
                                    headers={"X-Asado-User": "admin", "X-Asado-Role": "admin",
                                             "Cookie": "c23_session=robada", "Accept-Language": "es-AR"})
        assert status == 200 and json.loads(data)["route"] == "/echo", data
        last = received["last"]
        assert last["path"] == "/echo?a=1&b=dos" and last["method"] == "POST" and json.loads(last["body"]) == {"x": 1}
        h = last["headers"]
        assert h["x-asado-user"] == "gw_est" and h["x-asado-role"] == "student" and h["x-asado-guest"] == "0"
        assert h["x-asado-user-id"] == str(gw_user["id"]) and h["x-asado-contract"] == "1"
        assert "cookie" not in h and "authorization" not in h and h["accept-language"] == "es-AR"
        assert h["x-asado-request-id"] == headers["X-Request-Id"]
        assert headers.get("Set-Cookie") is None and headers.get("X-Interno") is None
        assert headers["Content-Type"].startswith("application/json")
        status, headers, _ = raw("GET", f"{base}/html", token=tok)
        assert status == 200 and "sandbox" in headers["Content-Security-Policy"]
        assert raw("GET", f"{base}/falla", token=tok)[0] == 500
        for bad in ("a/../echo", "%2e%2e/echo", "a//b", ".oculto"):
            assert raw("GET", f"{base}/{bad}", token=tok)[0] == 400, bad
        assert received["last"]["path"] != "/oculto"
        # Los administradores entran a todas las apps.
        assert raw("DELETE", f"{base}/echo", token=token_admin)[0] == 200
        assert received["last"]["headers"]["x-asado-role"] == "admin"
        print("   [OK] Reenvío con identidad firmada; no pasan cookies, credenciales ni X-Asado-* del cliente.")

        # 23.4 Sin respuesta del backend: tiempo excedido (504) y caído (502).
        assert raw("GET", f"{base}/lento", token=tok)[0] == 504
        apps_mod.APPS[app_id]["backend_url"] = f"http://127.0.0.1:{get_free_port()}"
        assert raw("GET", f"{base}/echo", token=tok)[0] == 502
        apps_mod.APPS[app_id]["backend_url"] = backend_url
        # Gateway apagado (sin secreto): 503.
        cfg.APP_GATEWAY_SECRET = ""
        try:
            assert raw("GET", f"{base}/echo", token=tok)[0] == 503
        finally:
            cfg.APP_GATEWAY_SECRET = secret
        print("   [OK] Backend lento (504), caído (502) o gateway sin secreto (503).")

        # 23.5 Límite de peticiones por usuario y por app.
        cfg.APP_GATEWAY_RATE_PER_MINUTE = 3
        try:
            http_json("POST", "/api/admin/users", {"username": "gw_rl", "email": "gw_rl@test.com",
                                                   "password": "Fuerte#2026x", "apps": [app_id]}, token=token_admin)
            tok_rl = http_json("POST", "/api/auth/login", {"username": "gw_rl", "password": "Fuerte#2026x"})["token"]
            assert [raw("GET", f"{base}/echo", token=tok_rl)[0] for _ in range(4)] == [200, 200, 200, 429]
        finally:
            cfg.APP_GATEWAY_RATE_PER_MINUTE = 1000
        print("   [OK] Límite de peticiones por minuto en el gateway.")

        # 23.6 Invitados: código de la app, solo su app, y cupo por código y dispositivo.
        http_json("POST", "/api/admin/guest-codes", {"app": app_id, "code": "INV-GW", "max_uses": 5},
                  token=token_admin)
        g = http_json("POST", "/api/auth/guest-login", {"guest_code": "INV-GW", "device_id": "dev_gw_1",
                                                        "app": app_id})
        assert g["guest_info"]["max_executions"] == 3 and g["guest_info"]["usage_label"] == "consultas"
        tok_g = g["token"]
        assert raw("GET", "/api/apps/ide/echo", token=tok_g)[0] == 404
        assert raw("GET", "/api/files", token=tok_g)[0] == 403  # el IDE no es su app
        assert raw("GET", f"{base}/echo", token=tok_g)[0] == 200
        assert received["last"]["headers"]["x-asado-guest"] == "1"
        assert [raw("POST", f"{base}/query", {"sql": "SELECT 1"}, token=tok_g)[0] for _ in range(3)] == [200] * 3
        status, _, data = raw("POST", f"{base}/query", {"sql": "SELECT 1"}, token=tok_g)
        assert status == 403 and json.loads(data).get("guest_limit") is True, data
        assert raw("GET", f"{base}/echo", token=tok_g)[0] == 200  # lo que no consume, sigue
        me = http_json("GET", "/api/auth/me", token=tok_g)
        assert me["guest_info"]["remaining_executions"] == 0
        err = expect_error("POST", "/api/auth/guest-login", {"guest_code": "INV-GW", "device_id": "dev_gw_1",
                                                             "app": app_id})
        assert "3 consultas" in err["error"], err
        # Si el backend no responde, el uso reservado se devuelve.
        tok_g2 = http_json("POST", "/api/auth/guest-login", {"guest_code": "INV-GW", "device_id": "dev_gw_2",
                                                             "app": app_id})["token"]
        apps_mod.APPS[app_id]["backend_url"] = f"http://127.0.0.1:{get_free_port()}"
        assert raw("POST", f"{base}/query", {"sql": "SELECT 1"}, token=tok_g2)[0] == 502
        apps_mod.APPS[app_id]["backend_url"] = backend_url
        me2 = http_json("GET", "/api/auth/me", token=tok_g2)
        assert me2["guest_info"]["remaining_executions"] == 3, me2["guest_info"]
        # Un invitado del IDE no entra a otra app.
        http_json("POST", "/api/admin/guest-codes", {"app": "ide", "code": "INV-GW-IDE", "max_uses": 2},
                  token=token_admin)
        ide_guest = http_json("POST", "/api/auth/guest-login", {"guest_code": "INV-GW-IDE", "device_id": "dev_gw_3"})
        assert raw("GET", f"{base}/echo", token=ide_guest["token"])[0] == 403
        print("   [OK] Invitados: solo su app, cupo de consultas por código y dispositivo, y devolución si falla.")

        # 23.7 Estado del sistema y catálogo: versión del backend y nada interno publicado.
        system = http_json("GET", "/api/admin/system", token=token_admin)
        probe = [b for b in system["app_backends"] if b["id"] == app_id][0]
        assert probe["ok"] is True and probe["version"] == "0.0.1" and probe["upstream"] == "prueba@abc1234"
        catalog = http_json("GET", "/api/apps", token=token_admin)["apps"]
        assert all("backend_url" not in a and "guest_usage_routes" not in a for a in catalog)
        apps_mod.APPS[app_id]["backend_url"] = f"http://127.0.0.1:{get_free_port()}"
        system = http_json("GET", "/api/admin/system", token=token_admin)
        assert any("App de prueba del gateway" in w for w in system["warnings"]), system["warnings"]
        apps_mod.APPS[app_id]["backend_url"] = backend_url
        print("   [OK] Estado del sistema con /health y /version de cada backend; el catálogo no expone la URL interna.")
    finally:
        apps_mod.APPS.pop(app_id, None)
        if app_id in apps_mod.ACCOUNT_APPS:
            apps_mod.ACCOUNT_APPS.remove(app_id)
        server.shutdown()


async def test_pampero_sql(token_admin, expect_error):
    base = "/api/apps/pampero-sql"
    repo = os.path.dirname(ROOT_DIR)

    def raw(method, path, body=None, token=None, headers=None):
        req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", method=method,
                                     data=json.dumps(body).encode("utf-8") if body is not None else None,
                                     headers={"Content-Type": "application/json", **(headers or {})})
        if token:
            req.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(req) as resp:
                return resp.status, json.loads(resp.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")

    def query(token, sql, headers=None):
        return raw("POST", f"{base}/api/query", {"platform": "postgresql", "database": "pampero", "query": sql},
                   token, headers)

    # 24.1 Catálogo, versión y estado del sistema.
    app = {a["id"]: a for a in http_json("GET", "/api/apps")["apps"]}["pampero-sql"]
    with open(os.path.join(repo, "apps", "pampero-sql", "asado", "version.json")) as fh:
        version = json.load(fh)
    assert app["guest"] is True and "backend_url" not in app and "guest_max_uses" not in app
    assert (app["version"], app["upstream"]) == (version["version"], version["upstream"]), (app, version)
    # El frontend muestra el cupo de invitado de la app antes de entrar.
    limits = http_json("GET", "/api/config")["guest_limits"]
    assert limits["pampero-sql"] == {"max_uses": 4, "label": "consultas"}, limits
    assert limits["ide"]["label"] == "ejecuciones", limits
    probe = [b for b in http_json("GET", "/api/admin/system", token=token_admin)["app_backends"]
             if b["id"] == "pampero-sql"][0]
    assert probe["ok"] and probe["version"] == version["version"] and probe["upstream"] == version["upstream"]
    # La administración ve las bases de práctica con su versión y conexión...
    db = probe["databases"][0]
    assert (db["name"], db["engine"], db["ok"]) == ("pampero", "PostgreSQL", True), db
    assert db["version"].startswith("16.") and db["user"] == "pampero_lector", db
    print(f"   [OK] Pampero SQL {version['version']} ({version['upstream']}) en el catálogo y en el estado del sistema.")

    # 24.2 Una cuenta con la app ejecuta consultas de solo lectura sobre pampero.
    http_json("POST", "/api/admin/users", {"username": "ps_est", "email": "ps_est@test.com",
                                           "password": "Fuerte#2026x", "apps": ["pampero-sql"]}, token=token_admin)
    tok = http_json("POST", "/api/auth/login", {"username": "ps_est", "password": "Fuerte#2026x"})["token"]
    status, settings = raw("GET", f"{base}/api/settings", token=tok)
    assert status == 200 and settings["databases"] == {"pampero": ["postgresql"]}, settings
    assert settings["readOnlyMode"] is True and settings["maxResultRows"] == 50
    # La interfaz de los estudiantes recibe el motor y la versión, no el servidor ni el usuario.
    assert settings["connections"]["postgresql:pampero"]["engine"] == "PostgreSQL", settings
    assert "pampero_lector" not in json.dumps(settings) and "sqllab-pg" not in json.dumps(settings), settings
    status, ver = raw("GET", f"{base}/version", token=tok)
    assert status == 200 and "databases" not in ver, ver
    status, schema = raw("GET", f"{base}/api/schema?platform=postgresql&database=pampero", token=tok)
    tables = {t["name"] for t in schema["tables"]}
    assert {"clientes", "pedidos", "Detalles Pedido"} <= tables, tables
    status, res = query(tok, "SELECT nombrecontacto FROM clientes ORDER BY nombrecontacto LIMIT 3")
    assert status == 200 and res["columns"] == ["nombrecontacto"], res
    # Orden con el locale es_ES de la base del autor.
    assert [r["nombrecontacto"] for r in res["rows"]] == ["Alejandra Camino", "Alexander Feuer", "Ana Trujillo"]
    status, res = query(tok, "SELECT count(*) AS n FROM clientes")
    assert int(res["rows"][0]["n"]) == 91
    status, res = query(tok, "SELECT * FROM pedidos")
    assert res["truncated"] is True and len(res["rows"]) == 50
    status, res = query(tok, "DELETE FROM clientes")
    assert status == 400 and "lectura" in res["error"], res
    status, res = query(tok, "SELECT 1; SELECT 2")
    assert status == 400
    status, res = query(tok, "SELECT nombre_que_no_existe FROM clientes")
    assert status == 500 and res["error"] and "hint" in res, res
    # Lo corta Pampero SQL (1 s en las pruebas), antes que el gateway (2 s).
    status, res = query(tok, "SELECT pg_sleep(5)")
    assert status == 504 and "1000 ms" in res["error"], (status, res)
    print("   [OK] Consultas: resultados, filas máximas, solo lectura, una sentencia, errores con pista y tiempo máximo.")

    # 24.3 Lo del upstream que no se publica.
    for path in ("/api/stats", "/index.html", "/admin.html"):
        assert raw("GET", f"{base}{path}", token=tok)[0] == 404, path
    print("   [OK] No se sirven la interfaz original, el panel ni las estadísticas del upstream.")

    # 24.4 Ejercicios: se listan y se verifican contra la solución del autor.
    status, data = raw("GET", f"{base}/api/exercises", token=tok)
    guide = [g for g in data["guides"] if g["id"] == "bbdd1-u4"][0]
    with open(os.path.join(repo, "apps", "pampero-sql", "api", "exercises", "bbdd1-u4.json")) as fh:
        solution = [e for e in json.load(fh)["exercises"] if e["id"] == 1][0]["solucion"]["postgresql"]
    check = f"{base}/api/exercises/bbdd1-u4/1/check"
    status, res = raw("POST", check, {"platform": "postgresql", "query": solution}, tok)
    assert status == 200 and res["correcto"] is True, res
    status, res = raw("POST", check, {"platform": "postgresql", "query": "SELECT idcliente FROM clientes"}, tok)
    assert status == 200 and res["correcto"] is False and res["feedback"], res
    assert "solucion" not in json.dumps(guide)
    print("   [OK] Ejercicios: guías sin soluciones y verificación contra la del autor.")

    # 24.5 Historial en la cuenta: mismo formato que el del navegador, sin duplicados.
    entry = {"sql": "SELECT 1", "platform": "postgresql", "database": "pampero", "success": True}
    raw("POST", f"{base}/api/history", entry, tok)
    raw("POST", f"{base}/api/history", {**entry, "sql": "SELECT 2", "success": False}, tok)
    status, data = raw("POST", f"{base}/api/history", entry, tok)
    assert status == 200 and [h["sql"] for h in data["history"]] == ["SELECT 1", "SELECT 2"], data
    assert set(data["history"][0]) == {"sql", "platform", "database", "success", "ts"}
    for i in range(30):
        raw("POST", f"{base}/api/history", {**entry, "sql": f"SELECT {i + 10}"}, tok)
    assert len(raw("GET", f"{base}/api/history", token=tok)[1]["history"]) == 25
    assert raw("POST", f"{base}/api/history", {**entry, "sql": ""}, tok)[0] == 400
    http_json("POST", "/api/admin/users", {"username": "ps_otro", "email": "ps_otro@test.com",
                                           "password": "Fuerte#2026x", "apps": ["pampero-sql"]}, token=token_admin)
    tok2 = http_json("POST", "/api/auth/login", {"username": "ps_otro", "password": "Fuerte#2026x"})["token"]
    assert raw("GET", f"{base}/api/history", token=tok2)[1]["history"] == []
    assert raw("DELETE", f"{base}/api/history", token=tok)[1]["history"] == []
    print("   [OK] Historial en la cuenta: 25 entradas, sin duplicados, de cada usuario y borrable.")

    # 24.6 Sin la app, nada; invitados con su código y cupo de consultas.
    http_json("POST", "/api/admin/users", {"username": "ps_sin", "email": "ps_sin@test.com",
                                           "password": "Fuerte#2026x"}, token=token_admin)
    tok3 = http_json("POST", "/api/auth/login", {"username": "ps_sin", "password": "Fuerte#2026x"})["token"]
    assert query(tok3, "SELECT 1")[0] == 403
    http_json("POST", "/api/admin/guest-codes", {"app": "pampero-sql", "code": "INV-PAMPERO", "max_uses": 5},
              token=token_admin)
    g = http_json("POST", "/api/auth/guest-login", {"guest_code": "INV-PAMPERO", "device_id": "dev_ps",
                                                    "app": "pampero-sql"})
    gtok = g["token"]
    assert g["guest_info"]["max_executions"] == 4 and g["guest_info"]["usage_label"] == "consultas"
    assert raw("GET", f"{base}/api/history", token=gtok)[0] == 403
    assert raw("GET", "/api/files", token=gtok)[0] == 403
    assert [query(gtok, "SELECT 1")[0] for _ in range(3)] == [200, 200, 200]
    assert raw("POST", check, {"platform": "postgresql", "query": solution}, gtok)[0] == 200
    status, res = query(gtok, "SELECT 1")
    assert status == 403 and res.get("guest_limit") is True, res
    assert raw("GET", f"{base}/api/schema?platform=postgresql&database=pampero", token=gtok)[0] == 200
    print("   [OK] Cuenta sin la app (403); invitado: sin historial en la cuenta y cupo de consultas y verificaciones.")

    # 24.7 Panel de administración de Pampero SQL: quién entra y qué ve.
    panel = "/api/app-admin/pampero-sql"
    assert raw("GET", f"{panel}/me")[0] == 401
    assert raw("GET", f"{panel}/me", token=tok)[0] == 403
    assert raw("GET", "/api/app-admin/ide/me", token=token_admin)[0] == 404
    assert raw("GET", f"{panel}/me", token=token_admin)[1]["level"] == "admin"
    catalog = {a["id"]: a for a in http_json("GET", "/api/apps", token=tok)["apps"]}
    assert "admin_path" not in catalog["pampero-sql"]
    # Admin de la app (sin ser admin de asado), nombrado desde la administración.
    jorge = http_json("POST", "/api/admin/users", {"username": "ps_jorge", "email": "ps_jorge@test.com",
                                                   "password": "Fuerte#2026x", "role": "teacher",
                                                   "apps": ["pampero-sql"]}, token=token_admin)["user"]
    tok_j = http_json("POST", "/api/auth/login", {"username": "ps_jorge", "password": "Fuerte#2026x"})["token"]
    assert raw("GET", f"{panel}/me", token=tok_j)[0] == 403
    res = http_json("PUT", "/api/admin/users/app-admins", {"user_id": jorge["id"], "app": "pampero-sql",
                                                           "admin": True}, token=token_admin)
    assert res["admin_apps"] == ["pampero-sql"]
    expect_error("PUT", "/api/admin/users/app-admins", {"user_id": jorge["id"], "app": "ide", "admin": True},
                 token=token_admin)
    assert raw("GET", f"{panel}/me", token=tok_j)[1]["level"] == "admin"
    catalog = {a["id"]: a for a in http_json("GET", "/api/apps", token=tok_j)["apps"]}
    assert catalog["pampero-sql"]["admin_path"] == "/pampero-sql/admin" and "admin_path" not in catalog["ide"]
    assert raw("GET", "/api/admin/users", token=tok_j)[0] == 403  # nada de asado
    print("   [OK] Panel: admins de asado y de la app; el resto no entra y el admin de la app no ve asado.")

    # 24.8 Registro de consultas y verificaciones: SQL, resultado, filas (no las filas), IP y dispositivo.
    query(tok, "SELECT count(*) AS n FROM clientes", {"X-Device-Id": "dev_panel_1"})
    status, data = raw("GET", f"{panel}/activity?q=ps_est&page_size=100", token=tok_j)
    assert status == 200 and data["total"] > 0, data
    count_row = [i for i in data["items"] if i["input"] == "SELECT count(*) AS n FROM clientes"][0]
    assert count_row["device_id"] == "dev_panel_1" and count_row["row_count"] == 1 and count_row["success"]
    assert count_row["ip"] and count_row["action"] == "query" and count_row["role"] == "student"
    errors = raw("GET", f"{panel}/activity?q=nombre_que_no_existe&result=error", token=tok_j)[1]["items"]
    detail = raw("GET", f"{panel}/activity/{errors[0]['id']}", token=tok_j)[1]["item"]
    assert detail["success"] is False and detail["error"] and "rows" not in detail, detail
    checks = raw("GET", f"{panel}/activity?action=check&result=correct&q=ps_est", token=tok_j)[1]["items"]
    assert checks and (checks[0]["guide"], checks[0]["exercise"]) == ("bbdd1-u4", "1"), checks
    guests = raw("GET", f"{panel}/activity?scope=guests&q=INV-PAMPERO", token=tok_j)[1]["items"]
    assert guests and all(g["guest_code"] == "INV-PAMPERO" and g["device_id"] == "dev_ps" for g in guests)
    assert raw("GET", f"{panel}/activity?result=nada", token=tok_j)[0] == 400
    print("   [OK] Registro: SQL, resultado y error, cantidad de filas, ejercicio, IP y dispositivo; invitados aparte.")

    # 24.9 Docentes: solo sus estudiantes con la app, sin invitados ni códigos.
    doc = http_json("POST", "/api/admin/users", {"username": "ps_doc", "email": "ps_doc@test.com",
                                                 "password": "Fuerte#2026x", "role": "teacher"},
                    token=token_admin)["user"]
    tok_d = http_json("POST", "/api/auth/login", {"username": "ps_doc", "password": "Fuerte#2026x"})["token"]
    assert raw("GET", f"{panel}/me", token=tok_d)[0] == 403
    course = http_json("POST", "/api/admin/courses", {"name": "Bases de datos panel", "short_name": "bd_panel",
                                                      "year": 2027, "period": "1c"}, token=token_admin)["course"]
    http_json("POST", "/api/admin/courses/teachers", {"course_id": course["id"], "user_id": doc["id"]},
              token=token_admin)
    users_by_name = {u["username"]: u for u in http_json("GET", "/api/admin/users?q=ps_", token=token_admin)["users"]}
    for name in ("ps_est", "ps_sin"):
        http_json("POST", "/api/admin/courses/students", {"course_id": course["id"],
                                                          "user_id": users_by_name[name]["id"]}, token=token_admin)
    assert raw("GET", f"{panel}/me", token=tok_d)[1]["level"] == "teacher"
    names = {u["username"] for u in raw("GET", f"{panel}/users", token=tok_d)[1]["items"]}
    assert names == {"ps_est"}, names  # ps_sin no tiene la app; ps_otro no es de su curso
    all_names = {u["username"] for u in raw("GET", f"{panel}/users?page_size=100", token=tok_j)[1]["items"]}
    assert {"ps_est", "ps_otro", "ps_jorge"} <= all_names and "ps_sin" not in all_names, all_names
    est_row = [u for u in raw("GET", f"{panel}/users?q=ps_est", token=tok_j)[1]["items"]][0]
    assert est_row["activity_count"] > 0 and est_row["last_activity"]
    own = raw("GET", f"{panel}/activity?page_size=100", token=tok_d)[1]["items"]
    assert own and {i["username"] for i in own} == {"ps_est"}
    query(tok2, "SELECT 1")
    otro_log = raw("GET", f"{panel}/activity?q=ps_otro", token=tok_j)[1]["items"]
    assert raw("GET", f"{panel}/activity/{otro_log[0]['id']}", token=tok_d)[0] == 404
    assert raw("GET", f"{panel}/activity?scope=guests", token=tok_d)[0] == 403
    assert raw("GET", f"{panel}/codes", token=tok_d)[0] == 403
    print("   [OK] Docentes: solo sus estudiantes con la app y su actividad; sin invitados ni códigos.")

    # 24.10 Contraseñas: docentes a sus estudiantes; admin de la app a estudiantes y docentes con la app.
    new_pw = {"new_password": "Nueva#Panel2026"}
    assert raw("POST", f"{panel}/users/{users_by_name['ps_est']['id']}/password", new_pw, tok_d)[0] == 200
    assert raw("GET", f"{base}/api/history", token=tok)[0] == 401  # se cerraron sus sesiones
    tok = http_json("POST", "/api/auth/login", {"username": "ps_est", "password": "Nueva#Panel2026"})["token"]
    assert raw("POST", f"{panel}/users/{users_by_name['ps_otro']['id']}/password", new_pw, tok_d)[0] == 403
    http_json("PUT", "/api/admin/users/apps", {"user_id": doc["id"], "app": "pampero-sql", "enabled": True},
              token=token_admin)
    assert raw("POST", f"{panel}/users/{doc['id']}/password", new_pw, tok_j)[0] == 200
    tok_d = http_json("POST", "/api/auth/login", {"username": "ps_doc", "password": "Nueva#Panel2026"})["token"]
    admin_id = http_json("GET", "/api/admin/users?role=admin", token=token_admin)["users"][0]["id"]
    assert raw("POST", f"{panel}/users/{admin_id}/password", new_pw, tok_j)[0] == 403
    assert raw("POST", f"{panel}/users/{users_by_name['ps_sin']['id']}/password", new_pw, tok_j)[0] == 403
    status, res = raw("POST", f"{panel}/users/{users_by_name['ps_otro']['id']}/password",
                      {"new_password": "corta"}, tok_j)
    assert status == 400, res
    resets = http_json("GET", "/api/admin/logs/password-resets?q=ps_doc", token=token_admin)["items"]
    assert any(r["actor_username"] == "ps_jorge" and r["actor_role"] == "app_admin" for r in resets), resets
    print("   [OK] Contraseñas: docente a sus estudiantes; admin de la app a estudiantes y docentes, nunca a admins.")

    # 24.11 Quitar el acceso y códigos de acceso de la app (solo admin de la app).
    assert raw("DELETE", f"{panel}/users/{users_by_name['ps_otro']['id']}/app", token=tok_d)[0] == 403
    assert raw("DELETE", f"{panel}/users/{users_by_name['ps_otro']['id']}/app", token=tok_j)[0] == 200
    assert query(tok2, "SELECT 1")[0] == 403
    status, res = raw("POST", f"{panel}/codes", {"code": "PAMPERO-PANEL", "max_uses": 30}, tok_j)
    assert status == 200, res
    codes = raw("GET", f"{panel}/codes", token=tok_j)[1]["codes"]
    assert codes and all(c["app"] == "pampero-sql" for c in codes)
    http_json("POST", "/api/admin/app-codes", {"app": "ide", "code": "IDE-PANEL"}, token=token_admin)
    ide_code = [c for c in http_json("GET", "/api/admin/app-codes?app=ide", token=token_admin)["codes"]
                if c["code"] == "IDE-PANEL"][0]
    assert raw("PATCH", f"{panel}/codes", {"id": ide_code["id"], "active": False}, tok_j)[0] == 404
    panel_code = [c for c in codes if c["code"] == "PAMPERO-PANEL"][0]
    assert raw("PATCH", f"{panel}/codes", {"id": panel_code["id"], "active": False}, tok_j)[0] == 200
    # La administración de asado ve el mismo código.
    assert any(c["code"] == "PAMPERO-PANEL" and not c["active"]
               for c in http_json("GET", "/api/admin/app-codes?app=pampero-sql", token=token_admin)["codes"])
    print("   [OK] Quitar el acceso y códigos de acceso de la app; la administración de asado ve los mismos códigos.")


async def test_visualizador_ae(token_admin, expect_error):
    base = "/api/apps/visualizador-ae"
    repo = os.path.dirname(ROOT_DIR)

    def raw(method, path, body=None, token=None):
        req = urllib.request.Request(
            f"http://127.0.0.1:{PORT}{path}",
            method=method,
            data=json.dumps(body).encode("utf-8") if body is not None else None,
            headers={"Content-Type": "application/json"},
        )
        if token:
            req.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(req) as resp:
                return resp.status, json.loads(resp.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")

    # 25.1 Catálogo, versión y estado del sistema.
    app = {a["id"]: a for a in http_json("GET", "/api/apps")["apps"]}["visualizador-ae"]
    with open(os.path.join(repo, "apps", "visualizador-ae", "version.json")) as fh:
        version = json.load(fh)
    assert app["guest"] is True and "backend_url" not in app and "guest_max_uses" not in app
    assert app["version"] == version["version"], (app, version)
    limits = http_json("GET", "/api/config")["guest_limits"]
    assert limits["visualizador-ae"] == {"max_uses": 3, "label": "guardados"}, limits
    probe = [b for b in http_json("GET", "/api/admin/system", token=token_admin)["app_backends"]
             if b["id"] == "visualizador-ae"][0]
    assert probe["ok"] and probe["version"] == version["version"]
    assert probe["databases"][0]["ok"] is True and probe["databases"][0]["engine"] == "PostgreSQL"
    print(f"   [OK] Visualizador AE {version['version']} en el catálogo y en el estado del sistema.")

    # 25.2 Persistencia de archivos/sesiones y aislamiento por usuario.
    http_json("POST", "/api/admin/users", {"username": "vis_est1", "email": "vis_est1@test.com",
                                           "password": "Fuerte#2026x", "apps": ["visualizador-ae"]}, token=token_admin)
    http_json("POST", "/api/admin/users", {"username": "vis_est2", "email": "vis_est2@test.com",
                                           "password": "Fuerte#2026x", "apps": ["visualizador-ae"]}, token=token_admin)
    tok1 = http_json("POST", "/api/auth/login", {"username": "vis_est1", "password": "Fuerte#2026x"})["token"]
    tok2 = http_json("POST", "/api/auth/login", {"username": "vis_est2", "password": "Fuerte#2026x"})["token"]

    payload = {
        "name": "Lista doble TP1",
        "structure_type": "doubly_linked",
        "config": {"valueType": "text", "hasTail": True},
        "state": {"nodes": [{"id": "n1", "value": "uno"}, {"id": "n2", "value": "dos"}]},
        "history": [{"op": "append", "label": "Insertar al final: dos", "params": {"value": "dos"},
                     "before": [{"id": "n1", "value": "uno"}],
                     "after": [{"id": "n1", "value": "uno"}, {"id": "n2", "value": "dos"}]}],
    }
    st, created = raw("POST", f"{base}/api/workspaces", payload, tok1)
    assert st == 201 and created["workspace"]["name"] == "Lista doble TP1", (st, created)
    ws_id = created["workspace"]["id"]
    assert raw("GET", f"{base}/api/workspaces", token=tok1)[1]["workspaces"][0]["node_count"] == 2
    assert raw("GET", f"{base}/api/workspaces", token=tok2)[1]["workspaces"] == []
    assert raw("GET", f"{base}/api/workspaces/{ws_id}", token=tok2)[0] == 404

    # Texto > 6 chars es rechazado.
    bad = {**payload, "state": {"nodes": [{"id": "n1", "value": "demasiado_largo"}]}}
    assert raw("POST", f"{base}/api/workspaces", bad, tok1)[0] == 400

    st, updated = raw("PUT", f"{base}/api/workspaces/{ws_id}", {**payload, "config": {"valueType": "text", "hasTail": False}}, tok1)
    assert st == 200 and updated["workspace"]["config"]["hasTail"] is False
    assert raw("DELETE", f"{base}/api/workspaces/{ws_id}", token=tok1)[0] == 200
    print("   [OK] Persistencia de archivos/sesiones, validaciones y aislamiento entre usuarios.")

    # 25.3 Sin la app, 403; invitados con cupo de guardados y restauración.
    http_json("POST", "/api/admin/users", {"username": "vis_sin", "email": "vis_sin@test.com",
                                           "password": "Fuerte#2026x"}, token=token_admin)
    tok_sin = http_json("POST", "/api/auth/login", {"username": "vis_sin", "password": "Fuerte#2026x"})["token"]
    assert raw("GET", f"{base}/api/workspaces", token=tok_sin)[0] == 403

    http_json("POST", "/api/admin/guest-codes", {"app": "visualizador-ae", "code": "INV-VIS", "max_uses": 5},
              token=token_admin)
    g = http_json("POST", "/api/auth/guest-login", {"guest_code": "INV-VIS", "device_id": "dev_vis",
                                                    "app": "visualizador-ae"})
    gtok = g["token"]
    assert g["guest_info"]["max_executions"] == 3 and g["guest_info"]["usage_label"] == "guardados"
    assert raw("GET", "/api/files", token=gtok)[0] == 403

    # 3 guardados permitidos; el 4.º alcanza el cupo.
    st, g_ws = raw("POST", f"{base}/api/workspaces", payload, gtok)
    assert st == 201
    gid = g_ws["workspace"]["id"]
    assert raw("PUT", f"{base}/api/workspaces/{gid}", payload, gtok)[0] == 200
    assert raw("POST", f"{base}/api/workspaces", payload, gtok)[0] == 201
    st, lim = raw("POST", f"{base}/api/workspaces", payload, gtok)
    assert st == 403 and lim.get("guest_limit") is True, (st, lim)
    assert raw("GET", f"{base}/api/workspaces", token=gtok)[0] == 200
    print("   [OK] Cuenta sin la app (403); invitado con persistencia y cupo de guardados.")


async def run_tests():
    if SPAWN_SERVER:
        server_thread = threading.Thread(target=start_embedded_server, daemon=True)
        server_thread.start()
        ready = await wait_for_server(PORT)
        if not ready:
            raise RuntimeError(f"El servidor no respondió en el puerto {PORT} después de 5 segundos.")

    print(f"\n==================================================")
    print(f"  Iniciando Suite de Pruebas en puerto {PORT}")
    print(f"==================================================")

    # 1. Login alumno1
    print("\n1. Probando Login de usuario 'alumno1'...")
    res_u1 = http_json("POST", "/api/auth/login", {"username": "alumno1", "password": "password123"})
    assert res_u1["status"] == "ok"
    token_u1 = res_u1["token"]
    print("   [OK] Token recibido para alumno1.")

    # 2. Login alumno2
    print("\n2. Probando Login de usuario 'alumno2'...")
    res_u2 = http_json("POST", "/api/auth/login", {"username": "alumno2", "password": "password123"})
    assert res_u2["status"] == "ok"
    token_u2 = res_u2["token"]
    print("   [OK] Token recibido para alumno2.")

    # 3. Comprobar archivos por defecto de alumno1
    print("\n3. Verificando plantillas por defecto en alumno1...")
    files_u1 = http_json("GET", "/api/files", token=token_u1)["files"]
    paths_u1 = [f["path"] for f in files_u1]
    assert "templates/saludo.c" in paths_u1
    assert "templates/calculadora.c" in paths_u1
    assert "templates/descuento.c" in paths_u1
    # Las plantillas no usan free(): leer_string se libera solo al terminar.
    from backend.apps.ide.database.templates import DEFAULT_TEMPLATES
    from re import search as re_search
    assert not any(re_search(r"\bfree\(\s*\w", code) for code in DEFAULT_TEMPLATES.values())
    print(f"   [OK] Alumno1 tiene {len(paths_u1)} elementos iniciales en 'templates/'.")

    print("\n3.1. Verificando configuración de multiarchivo...")
    app_config = http_json("GET", "/api/config")
    assert isinstance(app_config.get("max_open_files"), int)
    assert app_config["max_open_files"] >= 1
    print(f"   [OK] Límite de archivos abiertos: {app_config['max_open_files']}.")

    # 4. Crear carpeta y archivo nuevo en alumno1: 'laboratorio1/calculo.c'
    print("\n4. Creando carpeta 'laboratorio1' y archivo 'laboratorio1/calculo.c'...")
    http_json("POST", "/api/folders", {"path": "laboratorio1"}, token=token_u1)
    
    code_subcarpeta = """#include <stdio.h>
#include <stdlib.h>
#include "utilidades.h"

int main(void) {
    int valor = leer_int("Valor: ");
    printf("Doble: %d\\n", valor * 2);
    return 0;
}
"""
    http_json("POST", "/api/files", {
        "path": "laboratorio1/calculo.c",
        "content": code_subcarpeta,
        "is_folder": False
    }, token=token_u1)

    # 5. Verificar aislamiento: alumno2 NO debe ver 'laboratorio1' de alumno1
    print("\n5. Verificando aislamiento entre entornos de alumnos...")
    files_u2 = http_json("GET", "/api/files", token=token_u2)["files"]
    paths_u2 = [f["path"] for f in files_u2]
    assert "laboratorio1/calculo.c" not in paths_u2
    print("   [OK] Confirmado: alumno2 no ve los archivos de alumno1.")

    # 6. Ejecución interactiva por WebSocket de un archivo dentro de subcarpeta
    print("\n6. Probando compilación transparente y PTY interactivo en subcarpeta...")
    ws_uri = f"ws://127.0.0.1:{PORT}/ws?token={token_u1}"
    async with websockets.connect(ws_uri) as ws:
        handshake = json.loads(await ws.recv())
        assert handshake["type"] == "connected"
        print("   [OK] WebSocket conectado como alumno1.")

        # Solicitar ejecución de 'laboratorio1/calculo.c'
        await ws.send(json.dumps({
            "action": "run",
            "active_file": "laboratorio1/calculo.c",
            "code": code_subcarpeta,
            "cols": 80,
            "rows": 24
        }))

        stdout_accum = ""
        sent_input = False

        while True:
            msg = json.loads(await ws.recv())
            mtype = msg.get("type")

            if mtype == "compile_success":
                print("   [OK] Compilado exitosamente en subcarpeta con utilidades.h.")
            elif mtype == "stdout":
                stdout_accum += msg.get("data", "")
                if "Valor:" in stdout_accum and not sent_input:
                    print("   [OK] Prompt recibido desde PTY. Enviando '42'...")
                    await ws.send(json.dumps({"action": "stdin", "data": "42\n"}))
                    sent_input = True
            elif mtype == "exit":
                print(f"   [OK] Proceso terminado con código {msg.get('code')}.")
                assert msg.get("code") == 0
                break

        assert "Doble: 84" in stdout_accum
        print("   [OK] Salida esperada verificada: Doble: 84")

    # 6.1. utilidades: prompt con %% y %s (antes se formateaba dos veces y el
    # programa se cerraba), línea de más de 255 caracteres sin restos para la
    # lectura siguiente, y un string de leer_string liberado desde un módulo
    # que no incluye utilidades.h (con --wrap no hay doble liberación al salir).
    print("\n6.1. Probando utilidades: prompt con %, líneas largas y liberación automática...")
    http_json("POST", "/api/folders", {"path": "libera"}, token=token_u1)
    modulo_h = "#ifndef MODULO_H\n#define MODULO_H\nvoid liberar(char *s);\n#endif\n"
    modulo_c = "#include <stdlib.h>\n#include \"modulo.h\"\nvoid liberar(char *s) { free(s); }\n"
    main_libera = """#include "utilidades.h"
#include "modulo.h"

int main(void) {
    string largo = leer_string("Texto: ");
    int d = leer_int("Descuento (%% sobre %s): ", "precio");
    printf("Largo %zu, descuento %d\\n", strlen(largo), d);
    liberar(largo);
    string otro = leer_string("Otro: ");
    printf("Fin %s\\n", otro);
    return 0;
}
"""
    for path, content in (("libera/modulo.h", modulo_h), ("libera/modulo.c", modulo_c),
                          ("libera/main.c", main_libera)):
        http_json("POST", "/api/files", {"path": path, "content": content, "is_folder": False},
                  token=token_u1)
    async with websockets.connect(ws_uri) as ws:
        json.loads(await ws.recv())
        await ws.send(json.dumps({"action": "run", "active_file": "libera/main.c",
                                  "code": main_libera, "cols": 80, "rows": 24}))
        out = ""
        answered = set()
        exit_code = None
        while exit_code is None:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "compile_error":
                raise AssertionError(f"No compiló: {msg}")
            if msg.get("type") == "stdout":
                out += msg.get("data", "")
                for prompt, answer in (("Texto: ", "x" * 600 + "\n"),
                                       ("sobre precio): ", " 15 \n"), ("Otro: ", "chau\n")):
                    if prompt in out and prompt not in answered:
                        answered.add(prompt)
                        await ws.send(json.dumps({"action": "stdin", "data": answer}))
            elif msg.get("type") == "exit":
                exit_code = msg.get("code")
        assert "Descuento (% sobre precio): " in out, out[-300:]
        assert "Largo 600, descuento 15" in out, out[-300:]
        assert "Fin chau" in out, out[-300:]
        assert "double free" not in out and exit_code == 0, (exit_code, out[-300:])
        print("   [OK] Prompt con %, línea de 600 caracteres y free desde otro módulo sin errores.")

    # 6.2. Tildes y ñ en la consola: una ñ impresa en dos escrituras separadas
    # (llega partida entre dos lecturas del PTY) no se convierte en "��", y el
    # borrado en la edición de línea elimina la ñ completa (IUTF8), no un byte.
    print("\n6.2. Probando tildes y ñ en la consola (salida partida y borrado)...")
    code_utf8 = """#include <unistd.h>
#include "utilidades.h"

int main(void) {
    string nombre = leer_string("Nombre: ");
    printf("Hola %s (%zu bytes)\\n", nombre, strlen(nombre));
    printf("Partida: ");
    fflush(stdout);
    putchar(0xC3);
    fflush(stdout);
    usleep(200000);
    putchar(0xB1);
    printf("and\\u00fa\\n");
    return 0;
}
"""
    http_json("POST", "/api/files", {"path": "utf8.c", "content": code_utf8, "is_folder": False},
              token=token_u1)
    async with websockets.connect(ws_uri) as ws:
        json.loads(await ws.recv())
        await ws.send(json.dumps({"action": "run", "active_file": "utf8.c",
                                  "code": code_utf8, "cols": 80, "rows": 24}))
        out = ""
        sent = False
        exit_code = None
        while exit_code is None:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "compile_error":
                raise AssertionError(f"No compiló: {msg}")
            if msg.get("type") == "stdout":
                out += msg.get("data", "")
                if "Nombre: " in out and not sent:
                    sent = True
                    # "Peñ", borrar (DEL, como envía xterm), "a": queda "Pea".
                    await ws.send(json.dumps({"action": "stdin", "data": "Peñ\x7fa\r"}))
            elif msg.get("type") == "exit":
                exit_code = msg.get("code")
        assert "Hola Pea (3 bytes)" in out, out[-300:]
        assert "Partida: ñandú" in out, out[-300:]
        assert "�" not in out and exit_code == 0, (exit_code, out[-300:])
        print("   [OK] ñ partida entre lecturas y borrado de la ñ sin caracteres rotos.")

    # 7. Probar compilación directa de templates/saludo.c (Validar que no haya conflicto 'multiple definition of main')
    print("\n7. Probando compilación de 'templates/saludo.c' (sin conflicto de múltiples main)...")
    saludo_file = http_json("GET", "/api/files/content?path=templates/saludo.c", token=token_u1)["file"]
    async with websockets.connect(ws_uri) as ws:
        await ws.recv() # connected
        await ws.send(json.dumps({
            "action": "run",
            "active_file": "templates/saludo.c",
            "code": saludo_file["content"]
        }))
        compiled_ok = False
        while True:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "compile_success":
                compiled_ok = True
                print("   [OK] templates/saludo.c compiló exitosamente sin conflicto de main.")
                await ws.send(json.dumps({"action": "stop"}))
                break
            elif msg.get("type") == "compile_error":
                raise AssertionError(f"Fallo de compilación en saludo.c: {msg.get('output')}")
        assert compiled_ok

    # 8. Probar endpoint de Mover Archivo
    print("\n8. Probando movimiento de archivo entre carpetas...")
    http_json("PUT", "/api/files/move", {
        "source_path": "laboratorio1/calculo.c",
        "target_folder": "templates"
    }, token=token_u1)
    paths_after_move = [f["path"] for f in http_json("GET", "/api/files", token=token_u1)["files"]]
    assert "templates/calculo.c" in paths_after_move
    assert "laboratorio1/calculo.c" not in paths_after_move
    print("   [OK] Archivo movido con éxito a 'templates/calculo.c'.")

    # 9. Probar limpieza de rutas relativas en error de compilación
    print("\n9. Probando limpieza de rutas (sin /tmp/... en la salida)...")
    async with websockets.connect(ws_uri) as ws:
        await ws.recv() # connected
        await ws.send(json.dumps({
            "action": "run",
            "active_file": "templates/calculo.c",
            "code": "int main() { sintaxis_invalida_total!!! }"
        }))
        while True:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "compile_error":
                out = msg.get("output", "")
                assert "/tmp/" not in out, f"La salida contiene rutas absolutas de /tmp/: {out}"
                assert "templates/calculo.c" in out
                print("   [OK] La salida de error contiene solo rutas relativas limpias:")
                print(f"        {out.splitlines()[0]}")
                break

    # 10. Probar resolución de dependencias por #include
    print("\n10. Probando compilación modular basada estrictamente en #include...")
    http_json("POST", "/api/folders", {"path": "modulo_test"}, token=token_u1)
    
    # modulo.h
    http_json("POST", "/api/files", {
        "path": "modulo_test/matematica.h",
        "content": "int duplicar(int n);\n",
        "is_folder": False
    }, token=token_u1)
    
    # modulo.c
    http_json("POST", "/api/files", {
        "path": "modulo_test/matematica.c",
        "content": "#include \"matematica.h\"\nint duplicar(int n) { return n * 2; }\n",
        "is_folder": False
    }, token=token_u1)

    # archivo_roto.c (¡tiene error de sintaxis pero NO está incluido!)
    http_json("POST", "/api/files", {
        "path": "modulo_test/no_incluido_con_error.c",
        "content": "este codigo tiene errores graves de sintaxis no debe compilarse!!!;\n",
        "is_folder": False
    }, token=token_u1)

    # main.c que incluye matematica.h
    main_code = """#include <stdio.h>
#include "matematica.h"

int main(void) {
    printf("Duplicado: %d\\n", duplicar(21));
    return 0;
}
"""
    http_json("POST", "/api/files", {
        "path": "modulo_test/main.c",
        "content": main_code,
        "is_folder": False
    }, token=token_u1)

    async with websockets.connect(ws_uri) as ws:
        await ws.recv() # connected
        await ws.send(json.dumps({
            "action": "run",
            "active_file": "modulo_test/main.c",
            "code": main_code
        }))
        dep_ok = False
        while True:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "compile_success":
                dep_ok = True
                print("   [OK] main.c compiló y enlazó matematica.c sin compilar el archivo roto no incluido.")
                await ws.send(json.dumps({"action": "stop"}))
                break
            elif msg.get("type") == "compile_error":
                raise AssertionError(f"Fallo al compilar con dependencias: {msg.get('output')}")
        assert dep_ok

    # 10.1. Probar que un buffer sucio de otro archivo abierto se use al compilar
    print("\n10.1. Probando compilación con buffers sucios de dependencias...")
    async with websockets.connect(ws_uri) as ws:
        await ws.recv()  # connected
        await ws.send(json.dumps({
            "action": "run",
            "active_file": "modulo_test/main.c",
            "code": main_code,
            "dirty_files": {
                "modulo_test/matematica.c": (
                    "#include \"matematica.h\"\n"
                    "int duplicar(int n) { return n * 3; }\n"
                )
            }
        }))
        output = ""
        while True:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "stdout":
                output += msg.get("data", "")
            elif msg.get("type") == "compile_error":
                raise AssertionError(f"Fallo al compilar con buffers sucios: {msg.get('output')}")
            elif msg.get("type") == "exit":
                break
        assert "Duplicado: 63" in output, f"Salida inesperada: {output!r}"
        print("   [OK] La dependencia se compiló con el buffer sucio enviado (21 * 3 = 63).")

    # 11. Probar descarga de ZIP con timestamp
    print("\n11. Probando descarga de archivos con timestamp...")
    import re
    # Descargar todo
    req_all = urllib.request.Request(f"http://127.0.0.1:{PORT}/api/download", headers={"Authorization": f"Bearer {token_u1}"})
    with urllib.request.urlopen(req_all) as resp:
        assert resp.status == 200
        dispo = resp.headers.get("Content-Disposition", "")
        print(f"   [OK] Encabezado descarga todo: {dispo}")
        assert re.search(r'codigo_alumno1_\d{4}_\d{2}_\d{2}_\d{4}\.zip', dispo)
        zip_data = resp.read()
        assert len(zip_data) > 0
        import zipfile, io
        zf = zipfile.ZipFile(io.BytesIO(zip_data))
        namelist = zf.namelist()
        assert "templates/saludo.c" in namelist or "templates/calculadora.c" in namelist

    # Descargar archivo individual
    req_single = urllib.request.Request(f"http://127.0.0.1:{PORT}/api/download?path=templates/saludo.c", headers={"Authorization": f"Bearer {token_u1}"})
    with urllib.request.urlopen(req_single) as resp:
        assert resp.status == 200
        dispo = resp.headers.get("Content-Disposition", "")
        print(f"   [OK] Encabezado descarga archivo: {dispo}")
        assert re.search(r'saludo_\d{4}_\d{2}_\d{2}_\d{4}\.c', dispo)
        content_single = resp.read().decode("utf-8")
        assert "leer_string" in content_single

    # 12. Probar botón de recrear plantillas
    print("\n7. Probando recreación de plantillas...")
    # Borrar una plantilla primero
    http_json("DELETE", "/api/files", {"path": "templates/saludo.c"}, token=token_u1)
    paths_after_del = [f["path"] for f in http_json("GET", "/api/files", token=token_u1)["files"]]
    assert "templates/saludo.c" not in paths_after_del
    print("   [OK] Archivo 'templates/saludo.c' eliminado temporalmente.")

    # Recrear
    res_reset = http_json("POST", "/api/templates/reset", token=token_u1)
    paths_after_reset = [f["path"] for f in res_reset["files"]]
    assert "templates/saludo.c" in paths_after_reset
    print("   [OK] Recreación exitosa: 'templates/saludo.c' restaurado.")

    # 13. Probar cambio de contraseña
    print("\n13. Probando cambio de contraseña...")
    temp_password = "clave_temporal_123"
    password_changed = False

    try:
        try:
            http_json("POST", "/api/auth/password", {
                "current_password": "password-incorrecta",
                "new_password": temp_password
            }, token=token_u1)
            raise AssertionError("Se aceptó una contraseña actual incorrecta.")
        except urllib.error.HTTPError as e:
            assert e.code == 400
            print("   [OK] Contraseña actual incorrecta rechazada.")

        res_pwd = http_json("POST", "/api/auth/password", {
            "current_password": "password123",
            "new_password": temp_password
        }, token=token_u1)
        assert res_pwd["status"] == "ok"
        password_changed = True
        print("   [OK] Contraseña actualizada correctamente.")

        try:
            http_json("POST", "/api/auth/login", {"username": "alumno1", "password": "password123"})
            raise AssertionError("La contraseña anterior sigue siendo válida.")
        except urllib.error.HTTPError as e:
            assert e.code == 401
            print("   [OK] La contraseña anterior ya no es válida.")

        res_new_login = http_json("POST", "/api/auth/login", {
            "username": "alumno1",
            "password": temp_password
        })
        assert res_new_login["status"] == "ok"
        print("   [OK] Login exitoso con la nueva contraseña.")
        token_u1 = res_new_login["token"]
    finally:
        if not password_changed:
            raise AssertionError("No se pudo cambiar la contraseña de alumno1.")

    try:
        http_json("POST", "/api/auth/password", {
            "current_password": temp_password,
            "new_password": "abc"
        }, token=token_u1)
        raise AssertionError("Se aceptó una contraseña nueva débil.")
    except urllib.error.HTTPError as e:
        assert e.code == 400
        print("   [OK] Contraseña nueva débil rechazada por la política.")

    # 14. Probar cursos, roles, creación de usuarios y carga masiva CSV
    print("\n14. Probando cursos, roles y carga masiva CSV...")
    res_admin = http_json("POST", "/api/auth/login", {"username": "admin", "password": "admin123"})
    assert res_admin["status"] == "ok"
    assert res_admin["user"]["role"] == "admin"
    token_admin = res_admin["token"]
    print("   [OK] Login de administrador con rol 'admin'.")

    try:
        http_json("GET", "/api/admin/users", token=token_u1)
        raise AssertionError("Un estudiante pudo acceder a los endpoints de administración.")
    except urllib.error.HTTPError as e:
        assert e.code == 403
        print("   [OK] Un estudiante recibe 403 al intentar acceder a administración.")

    res_course = http_json("POST", "/api/admin/courses", {
        "name": "Programación Test",
        "short_name": "prog_test",
        "year": 2027,
        "period": "1c"
    }, token=token_admin)
    assert res_course["status"] == "ok"
    course_id = res_course["course"]["id"]
    print(f"   [OK] Curso creado con id {course_id} y nombre corto 'prog_test'.")

    try:
        http_json("POST", "/api/admin/courses", {
            "name": "Programación Test duplicado",
            "short_name": "prog_test",
            "year": 2027,
            "period": "1c"
        }, token=token_admin)
        raise AssertionError("Se aceptó un nombre corto de curso duplicado.")
    except urllib.error.HTTPError as e:
        assert e.code == 400
        print("   [OK] Nombre corto de curso duplicado rechazado.")

    res_teacher = http_json("POST", "/api/admin/users", {
        "username": "docente_test",
        "email": "docente_test@test.com",
        "password": "Clave-Docente-2026",
        "role": "teacher",
        "apps": ["ide"]
    }, token=token_admin)
    teacher_id = res_teacher["user"]["id"]
    assert res_teacher["user"]["role"] == "teacher"

    res_student = http_json("POST", "/api/admin/users", {
        "username": "alumno_test",
        "email": "alumno_test@test.com",
        "password": "Clave-Alumno-2026",
        "role": "student",
        "apps": ["ide"]
    }, token=token_admin)
    assert res_student["user"]["role"] == "student"
    print("   [OK] Docente y estudiante creados desde administración.")

    http_json("POST", "/api/admin/courses/teachers", {
        "course_id": course_id,
        "user_id": teacher_id
    }, token=token_admin)
    print("   [OK] Docente asociado al curso.")

    csv_text = (
        "email,curso_nombre_corto\n"
        "alumno1@test.com,prog_test\n"
        "ALUMNO_TEST@test.com,PROG_TEST\n"
        "inexistente@test.com,prog_test\n"
        "alumno2,prog_test\n"
    )
    res_csv = http_json("POST", "/api/admin/courses/csv", {"csv": csv_text}, token=token_admin)
    assert res_csv["enrolled"] == 2, res_csv
    assert res_csv["already"] == 0
    assert len(res_csv["errors"]) == 2, res_csv
    res_csv_again = http_json("POST", "/api/admin/courses/csv",
                              {"csv": "email;curso_nombre_corto\nalumno1@test.com;prog_test\n"},
                              token=token_admin)
    assert res_csv_again["already"] == 1 and not res_csv_again["errors"], res_csv_again
    print("   [OK] CSV (email,curso_nombre_corto) procesado: 2 inscriptos, 2 errores informados; acepta ';'.")

    res_teacher_courses = http_json("POST", "/api/auth/login", {
        "username": "docente_test",
        "password": "Clave-Docente-2026"
    })
    token_teacher = res_teacher_courses["token"]
    teacher_courses = http_json("GET", "/api/courses/mine", token=token_teacher)["courses"]
    assert len(teacher_courses) == 1
    assert teacher_courses[0]["short_name"] == "prog_test"
    students_by_name = {s["username"]: s for s in teacher_courses[0]["students"]}
    assert {"alumno1", "alumno_test"}.issubset(students_by_name)
    print("   [OK] El docente ve el listado de estudiantes de su curso.")
    assert students_by_name["alumno1"]["last_login"], "Falta el último ingreso de alumno1."
    # Fechas en la zona de la plataforma (TIMEZONE, por defecto Buenos Aires):
    # con su desplazamiento, y la hora es la de esa zona, no la UTC.
    assert http_json("GET", "/api/config")["timezone"] == "America/Argentina/Buenos_Aires"
    last_login = datetime.datetime.fromisoformat(students_by_name["alumno1"]["last_login"])
    assert last_login.utcoffset() == datetime.timedelta(hours=-3), last_login
    ahora_local = datetime.datetime.now(zoneinfo.ZoneInfo("America/Argentina/Buenos_Aires"))
    assert abs((ahora_local - last_login).total_seconds()) < 600, (ahora_local, last_login)
    print("   [OK] Fechas con la zona horaria de la plataforma.")
    assert students_by_name["alumno_test"]["last_login"] is None
    print("   [OK] El docente ve el último ingreso de cada estudiante (None si nunca ingresó).")

    # 14.1 El docente cambia la contraseña de un estudiante de su curso.
    alumno_test_id = students_by_name["alumno_test"]["id"]
    token_alumno_test = http_json("POST", "/api/auth/login", {
        "username": "alumno_test", "password": "Clave-Alumno-2026"})["token"]
    try:
        http_json("POST", "/api/courses/student-password",
                  {"student_id": alumno_test_id, "new_password": "corta"}, token=token_teacher)
        raise AssertionError("Se aceptó una contraseña débil.")
    except urllib.error.HTTPError as e:
        assert e.code == 400
    res_tpw = http_json("POST", "/api/courses/student-password",
                        {"student_id": alumno_test_id, "new_password": "Nueva-Clave-77"},
                        token=token_teacher)
    assert res_tpw["status"] == "ok"
    try:
        http_json("GET", "/api/auth/me", token=token_alumno_test)
        raise AssertionError("La sesión del estudiante siguió abierta tras el cambio.")
    except urllib.error.HTTPError as e:
        assert e.code == 401
    try:
        http_json("POST", "/api/auth/login", {"username": "alumno_test", "password": "Clave-Alumno-2026"})
        raise AssertionError("La contraseña anterior siguió funcionando.")
    except urllib.error.HTTPError as e:
        assert e.code == 401
    assert http_json("POST", "/api/auth/login", {
        "username": "alumno_test", "password": "Nueva-Clave-77"})["status"] == "ok"
    print("   [OK] El docente cambió la contraseña del estudiante y se cerraron sus sesiones.")

    alumno2_id = http_json("GET", "/api/auth/me", token=token_u2)["user"]["id"]
    for target, tok, who in ((alumno2_id, token_teacher, "un estudiante ajeno"),
                             (teacher_id, token_teacher, "otro docente"),
                             (alumno_test_id, token_u1, "un estudiante")):
        try:
            http_json("POST", "/api/courses/student-password",
                      {"student_id": target, "new_password": "Otra-Clave-88"}, token=tok)
            raise AssertionError(f"Se permitió cambiar la contraseña de {who}.")
        except urllib.error.HTTPError as e:
            assert e.code == 403, (who, e.code)
    print("   [OK] No se puede cambiar la contraseña de alumnos ajenos, docentes, ni siendo estudiante.")

    from backend.database import Database
    audit = Database(seed=False).list_password_resets(alumno_test_id)
    assert len(audit) == 1 and audit[0]["actor_username"] == "docente_test", audit
    assert audit[0]["actor_role"] == "teacher" and audit[0]["course"] == "prog_test"
    print("   [OK] El cambio quedó registrado en la auditoría (docente, rol y curso).")
    http_json("POST", "/api/admin/users/reset-password",
              {"user_id": alumno_test_id, "new_password": "Clave-Admin-99"}, token=token_admin)
    audit = Database(seed=False).list_password_resets(alumno_test_id)
    assert len(audit) == 2 and audit[0]["actor_role"] == "admin" and audit[0]["course"] is None, audit
    assert http_json("POST", "/api/auth/login", {
        "username": "alumno_test", "password": "Clave-Admin-99"})["status"] == "ok"
    print("   [OK] El restablecimiento hecho por un administrador también queda auditado.")

    try:
        http_json("GET", "/api/admin/courses", token=token_teacher)
        raise AssertionError("Un docente pudo acceder a los endpoints de administración.")
    except urllib.error.HTTPError as e:
        assert e.code == 403
        print("   [OK] Un docente recibe 403 al intentar acceder a administración.")

    student_courses = http_json("GET", "/api/courses/mine", token=token_u1)["courses"]
    assert any(c["short_name"] == "prog_test" for c in student_courses)
    print("   [OK] El estudiante ve el curso al que fue incorporado.")

    # 15. Probar compartición de archivos con los docentes del curso
    print("\n15. Probando archivos compartidos con docentes...")
    student_id = http_json("GET", "/api/auth/me", token=token_u1)["user"]["id"]

    res_share = http_json("POST", "/api/shared-files", {
        "path": "templates/saludo.c",
        "action": "share"
    }, token=token_u1)
    assert res_share["status"] == "ok"
    assert res_share["shared"] is True
    assert res_share["already_shared"] is False
    print("   [OK] El estudiante compartió 'templates/saludo.c' con los docentes de su curso.")

    res_share_again = http_json("POST", "/api/shared-files", {
        "path": "templates/saludo.c",
        "action": "share"
    }, token=token_u1)
    assert res_share_again["already_shared"] is True
    print("   [OK] Compartir dos veces el mismo archivo es idempotente.")

    student_shared = http_json("GET", "/api/shared-files", token=token_u1)
    assert any(f["path"] == "templates/saludo.c" for f in student_shared["files"])
    print("   [OK] El estudiante ve su archivo como compartido.")

    teacher_shared = http_json("GET", "/api/shared-files", token=token_teacher)
    assert len(teacher_shared["courses"]) == 1
    shared_course = teacher_shared["courses"][0]
    assert shared_course["short_name"] == "prog_test"
    shared_student = next(s for s in shared_course["students"] if s["id"] == student_id)
    assert any(f["path"] == "templates/saludo.c" for f in shared_student["files"])
    print("   [OK] El docente ve los archivos agrupados por curso y estudiante.")

    res_content = http_json(
        "GET",
        f"/api/shared-files/content?student_id={student_id}&path=templates/saludo.c",
        token=token_teacher
    )
    assert res_content["student"]["id"] == student_id
    assert "int main" in res_content["file"]["content"]
    print("   [OK] El docente puede abrir el contenido del archivo compartido.")

    try:
        http_json("GET",
                  f"/api/shared-files/content?student_id={student_id}&path=templates/saludo.c",
                  token=token_u1)
        raise AssertionError("Un estudiante pudo acceder al endpoint de contenido compartido.")
    except urllib.error.HTTPError as e:
        assert e.code == 403
        print("   [OK] Un estudiante no puede acceder al contenido compartido de docentes.")

    res_other_teacher = http_json("POST", "/api/auth/login", {
        "username": "docente1",
        "password": "docente123"
    })
    token_other_teacher = res_other_teacher["token"]
    other_shared = http_json("GET", "/api/shared-files", token=token_other_teacher)
    assert other_shared["courses"] == []
    try:
        http_json("GET",
                  f"/api/shared-files/content?student_id={student_id}&path=templates/saludo.c",
                  token=token_other_teacher)
        raise AssertionError("Un docente ajeno accedió a un archivo compartido.")
    except urllib.error.HTTPError as e:
        assert e.code == 404
        print("   [OK] Un docente de otro curso no puede ver archivos compartidos ajenos.")

    # El docente ejecuta el archivo compartido usando los archivos del estudiante.
    ws_uri_teacher = f"ws://127.0.0.1:{PORT}/ws?token={token_teacher}"
    async with websockets.connect(ws_uri_teacher) as ws:
        await ws.recv()  # connected
        await ws.send(json.dumps({
            "action": "run",
            "active_file": "templates/saludo.c",
            "code": "",
            "shared_student_id": student_id,
            "cols": 80,
            "rows": 24
        }))
        while True:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "compile_success":
                print("   [OK] El docente compiló el archivo compartido del estudiante.")
                await ws.send(json.dumps({"action": "stop"}))
                break
            if msg.get("type") == "compile_error":
                raise AssertionError(f"No se pudo compilar el archivo compartido: {msg.get('output')}")

    ws_uri_other = f"ws://127.0.0.1:{PORT}/ws?token={token_other_teacher}"
    async with websockets.connect(ws_uri_other) as ws:
        await ws.recv()  # connected
        await ws.send(json.dumps({
            "action": "run",
            "active_file": "templates/saludo.c",
            "code": "",
            "shared_student_id": student_id
        }))
        while True:
            msg = json.loads(await ws.recv())
            if msg.get("type") == "compile_error":
                print("   [OK] La ejecución de archivos compartidos valida el curso del docente.")
                break

    # Renombrar el archivo compartido actualiza la referencia del docente.
    http_json("PUT", "/api/files/rename", {
        "old_path": "templates/saludo.c",
        "new_path": "templates/saludo_renombrado.c"
    }, token=token_u1)
    teacher_shared_renamed = http_json("GET", "/api/shared-files", token=token_teacher)
    renamed_paths = [
        f["path"]
        for c in teacher_shared_renamed["courses"]
        for s in c["students"]
        for f in s["files"]
    ]
    assert "templates/saludo_renombrado.c" in renamed_paths
    http_json("PUT", "/api/files/rename", {
        "old_path": "templates/saludo_renombrado.c",
        "new_path": "templates/saludo.c"
    }, token=token_u1)
    print("   [OK] Al renombrar un archivo compartido se actualiza la ruta para el docente.")

    res_unshare = http_json("POST", "/api/shared-files", {
        "path": "templates/saludo.c",
        "action": "unshare"
    }, token=token_u1)
    assert res_unshare["shared"] is False and res_unshare["removed"] is True
    assert http_json("GET", "/api/shared-files", token=token_teacher)["courses"] == []
    print("   [OK] El estudiante puede dejar de compartir el archivo.")

    try:
        http_json("GET",
                  f"/api/shared-files/content?student_id={student_id}&path=templates/saludo.c",
                  token=token_teacher)
        raise AssertionError("El docente siguió accediendo a un archivo descompartido.")
    except urllib.error.HTTPError as e:
        assert e.code == 404
        print("   [OK] Al descompartir, el docente pierde el acceso al archivo.")

    # Varios cursos por estudiante, códigos de curso y archivo: sección 22.

    # 16. Pruebas de seguridad
    print("\n16. Probando medidas de seguridad...")

    # 16.1 WebSocket sin token o con token inválido: cierre 4401.
    for label, uri in (
        ("sin token", f"ws://127.0.0.1:{PORT}/ws"),
        ("token inválido", f"ws://127.0.0.1:{PORT}/ws?token=invalido"),
    ):
        async with websockets.connect(uri) as ws_anon:
            try:
                await asyncio.wait_for(ws_anon.recv(), timeout=5)
                raise AssertionError(f"El WebSocket {label} entregó mensajes.")
            except websockets.exceptions.ConnectionClosed as closed:
                code = closed.rcvd.code if closed.rcvd else None
                assert code == 4401, f"Código de cierre inesperado: {code}"
        print(f"   [OK] WebSocket {label} cerrado con código 4401.")

    # 16.2 WebSocket desde otro origen: rechazado en el handshake.
    try:
        async with websockets.connect(ws_uri, origin="https://sitio-malicioso.example"):
            raise AssertionError("Se aceptó un WebSocket de otro origen.")
    except websockets.exceptions.InvalidStatus as e:
        assert e.response.status_code == 403
        print("   [OK] WebSocket desde otro origen rechazado (403).")

    # 16.3 Endpoints protegidos sin sesión.
    for path in ("/api/files", "/api/courses/mine", "/api/admin/users", "/api/download"):
        try:
            http_json("GET", path)
            raise AssertionError(f"{path} respondió sin sesión.")
        except urllib.error.HTTPError as e:
            assert e.code == 401, f"{path} devolvió {e.code}"
    print("   [OK] Los endpoints protegidos devuelven 401 sin sesión.")

    # 16.4 Rutas con ".." o absolutas rechazadas en la API y el WebSocket.
    for bad_path in ("../escape.c", "/etc/passwd", "a/../../b.c", "carpeta//x.c"):
        try:
            http_json("POST", "/api/files", {"path": bad_path, "content": "x"}, token=token_u1)
            raise AssertionError(f"Se aceptó la ruta inválida {bad_path!r}.")
        except urllib.error.HTTPError as e:
            assert e.code == 400
    async with websockets.connect(ws_uri) as ws:
        await ws.recv()
        await ws.send(json.dumps({
            "action": "run",
            "active_file": "../../../tmp/c23_escape.c",
            "code": "int main(void){return 0;}",
        }))
        msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
        assert msg["type"] == "compile_error" and "inválida" in msg["output"]
    assert not os.path.exists("/tmp/c23_escape.c")
    print("   [OK] Rutas inválidas rechazadas en la API y en el WebSocket.")

    # 16.5 El programa compilado no hereda secretos del entorno del servidor.
    os.environ["C23_TEST_SECRET"] = "no-deberia-verse"
    http_json("POST", "/api/files", {
        "path": "seguridad/env.c",
        "content": '#include <stdio.h>\n#include <stdlib.h>\nint main(void){const char *s=getenv("C23_TEST_SECRET");printf("SECRETO=%s\\n", s ? s : "(null)");return 0;}\n',
    }, token=token_u1)
    async with websockets.connect(ws_uri) as ws:
        await ws.recv()
        await ws.send(json.dumps({"action": "run", "active_file": "seguridad/env.c",
                                  "use_saved_version": True, "cols": 80, "rows": 24}))
        output = ""
        while True:
            msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=20))
            if msg["type"] == "stdout":
                output += msg["data"]
            elif msg["type"] in ("exit", "compile_error"):
                break
        assert "SECRETO=(null)" in output, output
    print("   [OK] El programa del estudiante no ve las variables de entorno del servidor.")

    # 16.6 Registro con contraseña débil rechazado.
    CODE = "cursadA_2027*"
    for weak in ("corta1", "solamenteletras", "12345678", "password123"):
        try:
            http_json("POST", "/api/auth/register", {
                "username": "nuevo_usuario", "email": "nuevo@test.com", "password": weak,
                "registration_code": CODE,
            })
            raise AssertionError(f"Se aceptó la contraseña débil {weak!r}.")
        except urllib.error.HTTPError as e:
            assert e.code == 400

    # 16.6.1 El registro exige un código vigente (respeta mayúsculas).
    for bad_code in (None, "", "cursada_2027*", "otro-codigo"):
        body = {"username": "nuevo_usuario", "email": "nuevo@test.com", "password": "Fuerte#2026x"}
        if bad_code is not None:
            body["registration_code"] = bad_code
        try:
            http_json("POST", "/api/auth/register", body)
            raise AssertionError(f"Se aceptó el registro con código {bad_code!r}.")
        except urllib.error.HTTPError as e:
            assert e.code == 400
    db_check = Database(seed=False)
    db_check.create_registration_code("vencido-2020", "Vencido", "2020-01-01")
    db_check.create_registration_code("cupo-uno", "Cupo 1", None, 1)
    try:
        http_json("POST", "/api/auth/register", {
            "username": "vencido_u", "email": "vencido@test.com", "password": "Fuerte#2026x",
            "registration_code": "vencido-2020"})
        raise AssertionError("Se aceptó un código vencido.")
    except urllib.error.HTTPError as e:
        assert e.code == 400
    http_json("POST", "/api/auth/register", {
        "username": "cupo_u1", "email": "cupo1@test.com", "password": "Fuerte#2026x",
        "registration_code": "cupo-uno"})
    try:
        http_json("POST", "/api/auth/register", {
            "username": "cupo_u2", "email": "cupo2@test.com", "password": "Fuerte#2026x",
            "registration_code": "cupo-uno"})
        raise AssertionError("Se superó el cupo del código.")
    except urllib.error.HTTPError as e:
        assert e.code == 400

    res_reg = http_json("POST", "/api/auth/register", {
        "username": "nuevo_usuario", "email": "nuevo@test.com", "password": "Fuerte#2026x",
        "registration_code": "  " + CODE + " ",
    })
    assert res_reg["status"] == "ok" and res_reg["user"]["role"] == "student"
    codes = {c["code"]: c for c in db_check.list_registration_codes()}
    assert codes[CODE]["uses"] == 1 and codes["cupo-uno"]["uses"] == 1
    db_check.set_registration_code_active(CODE, False)
    try:
        http_json("POST", "/api/auth/register", {
            "username": "otro_nuevo", "email": "otro_nuevo@test.com", "password": "Fuerte#2026x",
            "registration_code": CODE})
        raise AssertionError("Se aceptó un código desactivado.")
    except urllib.error.HTTPError as e:
        assert e.code == 400
    db_check.set_registration_code_active(CODE, True)
    print("   [OK] Registro: exige código vigente (inexistente, vencido, sin cupo o inactivo → 400).")
    print("   [OK] Registro con contraseña débil rechazado y con contraseña fuerte y código aceptado.")

    # 16.7 Bloqueo tras N intentos fallidos (429 con tiempo restante).
    for _ in range(5):
        try:
            http_json("POST", "/api/auth/login", {"username": "alumno2", "password": "incorrecta-1"})
        except urllib.error.HTTPError as e:
            assert e.code == 401
    try:
        http_json("POST", "/api/auth/login", {"username": "alumno2", "password": "password123"})
        raise AssertionError("No se bloqueó al usuario tras 5 intentos fallidos.")
    except urllib.error.HTTPError as e:
        assert e.code == 429
        body = json.loads(e.read().decode("utf-8"))
        assert body.get("retry_after", 0) > 0
        assert e.headers.get("Retry-After")
    print("   [OK] Tras 5 intentos fallidos el login devuelve 429 con el tiempo restante.")

    # 16.8 Logout invalida el token.
    http_json("POST", "/api/auth/logout", token=res_reg["token"])
    try:
        http_json("GET", "/api/auth/me", token=res_reg["token"])
        raise AssertionError("El token siguió siendo válido después del logout.")
    except urllib.error.HTTPError as e:
        assert e.code == 401
    print("   [OK] El logout invalida la sesión.")

    # 16.9 Esquema: todas las migraciones aplicadas y la API se niega a
    # arrancar si falta alguna.
    print("\n16.9. Probando migraciones de la base...")
    from backend.database import Database as _DbMig
    db_mig = _DbMig(seed=False)
    assert db_mig.pending_migrations() == []
    with db_mig.connection() as conn:
        cur = conn.cursor()
        cur.execute("SELECT version FROM dbmate_migrations ORDER BY version DESC LIMIT 1")
        ultima = cur.fetchone()[0]
        cur.execute("DELETE FROM dbmate_migrations WHERE version = %s", (ultima,))
    try:
        _DbMig(seed=False)
        raise AssertionError("La API arrancó con una migración pendiente.")
    except RuntimeError as exc:
        assert ultima in str(exc)
    finally:
        with db_mig.connection() as conn:
            conn.cursor().execute("INSERT INTO dbmate_migrations (version) VALUES (%s)", (ultima,))
    print("   [OK] Migraciones aplicadas y arranque bloqueado si falta alguna.")

    # 17. Invitados y bitácoras
    print("\n17. Probando invitados y bitácoras...")
    from backend.database import Database as _Db
    from backend import config as _config
    db_logs = _Db(seed=False)
    res_admin2 = http_json("POST", "/api/auth/login", {"username": "admin", "password": "admin123"})
    token_admin2 = res_admin2["token"]

    async def run_once(token, path, code):
        """Ejecuta un programa y devuelve los mensajes recibidos hasta exit/compile_error."""
        msgs = []
        async with websockets.connect(f"ws://127.0.0.1:{PORT}/ws?token={token}") as ws:
            await ws.recv()
            await ws.send(json.dumps({"action": "run", "active_file": path, "code": code}))
            while True:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=30))
                msgs.append(msg)
                if msg.get("type") in ("exit", "compile_error"):
                    return msgs

    # 17.1 Cupo y tiempo del invitado calculados en el servidor.
    db_logs.create_guest_code("PRUEBA-INV", max_uses=5)
    res_guest = http_json("POST", "/api/auth/guest-login",
                          {"guest_code": "PRUEBA-INV", "device_id": "dev_pruebas_1"})
    token_guest = res_guest["token"]
    info = res_guest["guest_info"]
    assert info["remaining_executions"] == _config.GUEST_MAX_EXECUTIONS
    assert 0 < info["remaining_seconds"] <= _config.GUEST_SESSION_HOURS * 3600
    guest_code_ok = "#include <stdio.h>\nint main(void){ puts(\"hola\"); return 0; }\n"
    msgs = await run_once(token_guest, "main.c", guest_code_ok)
    quota_msgs = [m for m in msgs if m.get("type") == "guest_quota"]
    assert quota_msgs and quota_msgs[-1]["remaining_executions"] == _config.GUEST_MAX_EXECUTIONS - 1
    await run_once(token_guest, "main.c", "int main(void){ return 3 }\n")
    me = http_json("GET", "/api/auth/me", token=token_guest)
    assert me["guest_info"]["remaining_executions"] == _config.GUEST_MAX_EXECUTIONS - 2
    print("   [OK] Las ejecuciones del invitado se cuentan en la base: /me y otra conexión no reinician el cupo.")

    # 17.2 La sesión del invitado vence a las GUEST_SESSION_HOURS aunque esté activa.
    from backend.sessions import sessions as _sessions
    guest_user = _sessions.get_user(token_guest)
    _sessions.update_user({**guest_user, "guest_expires_at": time.time() - 1})
    try:
        http_json("GET", "/api/auth/me", token=token_guest)
        raise AssertionError("La sesión del invitado siguió válida después de vencer.")
    except urllib.error.HTTPError as e:
        assert e.code == 401
    print("   [OK] La sesión del invitado vence por tiempo absoluto.")

    # 17.2b Volver a entrar con el mismo código y dispositivo: mismo invitado
    # y mismo cupo, sin consumir otro uso del código; si el invitado ya se
    # purgó, se crea otro con la copia local de archivos; sin ejecuciones,
    # no entra.
    first_id = res_guest["user"]["id"]
    again = http_json("POST", "/api/auth/guest-login",
                      {"guest_code": "prueba-inv", "device_id": "dev_pruebas_1"})
    assert again["user"]["id"] == first_id and again["guest_info"]["resumed"] is True
    assert again["guest_info"]["remaining_executions"] == _config.GUEST_MAX_EXECUTIONS - 2
    code_row = [c for c in db_logs.list_guest_codes() if c["code"] == "PRUEBA-INV"][0]
    assert code_row["used_count"] == 1
    db_logs.delete_user(first_id)  # simula la purga
    local = [
        {"path": "tp/recuperado.c", "content": "int main(void){ return 0; }\n", "is_folder": False},
        {"path": "../fuera.c", "content": "x", "is_folder": False},
        {"path": "notas.txt", "content": "x", "is_folder": False},
    ]
    restored = http_json("POST", "/api/auth/guest-login",
                         {"guest_code": "PRUEBA-INV", "device_id": "dev_pruebas_1", "local_files": local})
    assert restored["user"]["id"] != first_id and restored["guest_info"]["restored_files"] == 1
    assert restored["guest_info"]["remaining_executions"] == _config.GUEST_MAX_EXECUTIONS - 2
    paths = {f["path"] for f in http_json("GET", "/api/files", token=restored["token"])["files"]}
    assert "tp/recuperado.c" in paths and "../fuera.c" not in paths and "notas.txt" not in paths
    assert not any(p.startswith("templates") for p in paths)
    saved_max = _config.GUEST_MAX_EXECUTIONS
    _config.GUEST_MAX_EXECUTIONS = 2
    try:
        http_json("POST", "/api/auth/guest-login", {"guest_code": "PRUEBA-INV", "device_id": "dev_pruebas_1"})
        raise AssertionError("Entró sin ejecuciones disponibles.")
    except urllib.error.HTTPError as e:
        assert e.code == 400 and "Ya usaste" in json.loads(e.read())["error"]
    finally:
        _config.GUEST_MAX_EXECUTIONS = saved_max
    print("   [OK] El invitado vuelve a entrar con el mismo código mientras le queden ejecuciones "
          "(mismo cupo y archivos, o restaurados del navegador).")

    # 17.3 Ejecuciones de usuarios en la bitácora (con código y salida).
    http_json("POST", "/api/admin/users", {"username": "alumno_bit", "email": "alumno_bit@test.com",
                                           "password": "Fuerte#2026x", "role": "student", "apps": ["ide"]}, token=token_admin2)
    token_a1 = http_json("POST", "/api/auth/login", {"username": "alumno_bit", "password": "Fuerte#2026x"})["token"]
    await run_once(token_a1, "bitacora.c", "#include <stdio.h>\nint main(void){ return 7; }\n")
    await run_once(token_a1, "bitacora_err.c", "int main(void){ return 0 }\n")
    ex = http_json("GET", "/api/admin/logs/executions?q=bitacora&page_size=10", token=token_admin2)
    by_file = {i["file_path"]: i for i in ex["items"]}
    assert by_file["bitacora.c"]["compiler_status"] == "ok"
    assert by_file["bitacora.c"]["end_reason"] == "finished" and by_file["bitacora.c"]["exit_code"] == 7
    assert by_file["bitacora.c"]["duration_ms"] is not None
    assert by_file["bitacora_err.c"]["compiler_status"] == "error" and by_file["bitacora_err.c"]["error_count"] >= 1
    assert "source_code" not in by_file["bitacora.c"]
    detail = http_json("GET", f"/api/ide/admin/executions/{by_file['bitacora_err.c']['id']}",
                       token=token_admin2)["execution"]
    assert "return 0 }" in detail["source_code"] and "error" in detail["compiler_output"]
    guests = http_json("GET", "/api/admin/logs/guest-executions?q=PRUEBA-INV", token=token_admin2)
    assert guests["total"] == 2 and all(i["role"] == "guest" for i in guests["items"])
    only_users = http_json("GET", "/api/admin/logs/executions?page_size=100", token=token_admin2)
    assert all(i["role"] != "guest" for i in only_users["items"])
    failed = http_json("GET", "/api/admin/logs/executions?status=error&q=bitacora", token=token_admin2)
    assert [i["file_path"] for i in failed["items"]] == ["bitacora_err.c"]
    print("   [OK] Las ejecuciones de usuarios e invitados quedan registradas y se filtran por separado.")

    # 17.4 Acciones: alta de usuario, archivos y logout; con filtros y paginación.
    http_json("POST", "/api/admin/users", {"username": "bitacora_u", "email": "bitacora@test.com",
                                           "password": "Fuerte#2026x", "role": "student", "apps": ["ide"]}, token=token_admin2)
    http_json("POST", "/api/files", {"path": "acciones/nuevo.c", "content": "", "is_folder": False}, token=token_a1)
    http_json("POST", "/api/files", {"path": "acciones/nuevo.c", "content": "x", "is_folder": False}, token=token_a1)
    http_json("PUT", "/api/files/rename", {"old_path": "acciones/nuevo.c", "new_path": "acciones/otro.c"}, token=token_a1)
    acts = http_json("GET", "/api/admin/logs/actions?action=user&q=bitacora_u", token=token_admin2)
    assert acts["total"] == 1 and acts["items"][0]["action"] == "user.create"
    assert acts["items"][0]["actor_username"] == "admin"
    file_acts = http_json("GET", "/api/admin/logs/actions?action=file&q=acciones/", token=token_admin2)
    names = [i["action"] for i in file_acts["items"]]
    assert names.count("file.create") == 1 and "file.rename" in names, names
    page1 = http_json("GET", "/api/admin/logs/actions?page=1&page_size=1", token=token_admin2)
    page2 = http_json("GET", "/api/admin/logs/actions?page=2&page_size=1", token=token_admin2)
    assert page1["total"] >= 3 and page1["items"][0]["id"] != page2["items"][0]["id"]
    print("   [OK] Acciones registradas (sin los guardados de archivos), filtradas y paginadas.")

    # 17.5 Inicios de sesión y restablecimientos de clave paginados.
    logins = http_json("GET", "/api/admin/logs/logins?q=alumno_bit&success=ok&page_size=5", token=token_admin2)
    assert logins["items"] and all(i["success"] and i["username"] == "alumno_bit" for i in logins["items"])
    resets = http_json("GET", "/api/admin/logs/password-resets", token=token_admin2)
    assert resets["total"] >= 1
    try:
        http_json("GET", "/api/admin/logs/actions", token=token_a1)
        raise AssertionError("Un estudiante pudo leer las bitácoras.")
    except urllib.error.HTTPError as e:
        assert e.code == 403
    print("   [OK] Inicios de sesión y restablecimientos de clave consultables solo por administradores.")

    # 17.6 Retención: purge_logs borra lo anterior al corte.
    with db_logs.connection() as conn:
        conn.cursor().execute(
            "UPDATE action_logs SET created_at = created_at - INTERVAL '400 days' WHERE target = 'bitacora_u'")
    removed = db_logs.purge_logs(180)
    assert removed["action_logs"] == 1
    assert removed["app_guest_usage"] == 0
    print("   [OK] La purga de bitácoras borra solo lo anterior a la retención.")

    # 18. Bloqueos, soporte y notificaciones por mail
    print("\n18. Probando bloqueos, soporte y notificaciones por mail...")
    from backend import notifications as _notifications

    def expect_error(method, path, body=None, token=None, code=400):
        try:
            http_json(method, path, body, token=token)
        except urllib.error.HTTPError as e:
            assert e.code == code, (path, e.code)
            return json.loads(e.read())
        raise AssertionError(f"{method} {path} debía fallar con {code}.")

    # 18.1 Bloqueo de usuario: cierra sus sesiones, impide el ingreso y se levanta.
    http_json("POST", "/api/admin/users", {"username": "bloq_u", "email": "bloq_u@test.com",
                                           "password": "Fuerte#2026x", "role": "student", "apps": ["ide"]}, token=token_admin2)
    token_b = http_json("POST", "/api/auth/login", {"username": "bloq_u", "password": "Fuerte#2026x"})["token"]
    blk = http_json("POST", "/api/admin/blocks", {"kind": "user", "value": "bloq_u", "reason": "prueba"},
                    token=token_admin2)
    assert blk["block"]["label"] == "bloq_u" and blk["sessions_closed"] >= 1
    expect_error("GET", "/api/auth/me", token=token_b, code=401)
    err = expect_error("POST", "/api/auth/login", {"username": "bloq_u", "password": "Fuerte#2026x"}, code=403)
    assert err.get("blocked") is True and "prueba" not in err["error"]
    expect_error("POST", "/api/admin/blocks", {"kind": "user", "value": "bloq_u"}, token=token_admin2)
    users_l = http_json("GET", "/api/admin/users?q=bloq_u", token=token_admin2)["users"]
    assert users_l[0]["block"]["id"] == blk["block"]["id"]
    expect_error("POST", "/api/admin/blocks", {"kind": "user", "value": "admin"}, token=token_admin2)
    expect_error("POST", "/api/admin/blocks", {"kind": "user", "value": "alumno_bit",
                                               "expires_at": "2020-01-01T00:00"}, token=token_admin2)
    http_json("DELETE", f"/api/admin/blocks?id={blk['block']['id']}", token=token_admin2)
    http_json("POST", "/api/auth/login", {"username": "bloq_u", "password": "Fuerte#2026x"})
    hist = http_json("GET", "/api/admin/blocks?status=inactive&q=bloq_u", token=token_admin2)
    assert hist["total"] == 1 and hist["items"][0]["revoked_by"] == "admin"
    print("   [OK] Bloqueo de usuario: cierra sesiones, impide ingresar, sin mostrar el motivo, y se levanta.")

    # 18.2 Bloqueo por IP (no alcanza a administradores) y por dispositivo de invitado.
    expect_error("POST", "/api/admin/blocks", {"kind": "ip", "value": "127.0.0.1"}, token=token_admin2)
    expect_error("POST", "/api/admin/blocks", {"kind": "ip", "value": "no-es-ip"}, token=token_admin2)
    ip_block = db_logs.create_block("ip", "127.0.0.1", "", "prueba", None, None)
    expect_error("POST", "/api/auth/login", {"username": "bloq_u", "password": "Fuerte#2026x"}, code=403)
    http_json("POST", "/api/auth/login", {"username": "admin", "password": "admin123"})
    db_logs.revoke_block(ip_block["id"], None)
    vencido = db_logs.create_block("user", str(users_l[0]["id"]), "bloq_u", "",
                                   datetime.datetime.now() - datetime.timedelta(minutes=1), None)
    http_json("POST", "/api/auth/login", {"username": "bloq_u", "password": "Fuerte#2026x"})
    db_logs.revoke_block(vencido["id"], None)
    db_logs.create_guest_code("BLOQ-DEV", max_uses=5)
    dev_tok = http_json("POST", "/api/auth/guest-login", {"guest_code": "BLOQ-DEV", "device_id": "dev_bloqueado"})["token"]
    http_json("POST", "/api/admin/blocks", {"kind": "device", "value": "dev_bloqueado"}, token=token_admin2)
    expect_error("GET", "/api/auth/me", token=dev_tok, code=401)
    expect_error("POST", "/api/auth/guest-login", {"guest_code": "BLOQ-DEV", "device_id": "dev_bloqueado"}, code=403)
    http_json("POST", "/api/auth/guest-login", {"guest_code": "BLOQ-DEV", "device_id": "dev_libre"})
    print("   [OK] Bloqueos por IP (salvo administradores), vencidos y por dispositivo de invitado.")

    # 18.3 Soporte sin mail: ticket público, límite por IP, respuesta manual y estados.
    assert http_json("GET", "/api/config")["mail_enabled"] is False
    # Sin SOURCE_CODE_URL la interfaz no muestra el enlace "Código fuente".
    assert http_json("GET", "/api/config")["source_code_url"] == ""
    # Email para pedir códigos de registro (sección del inicio).
    assert http_json("GET", "/api/config")["registration_contact_email"] == "codigos@ejemplo.edu"
    expect_error("POST", "/api/auth/forgot-password", {"identifier": "alumno_bit"}, code=404)
    ticket_body = {"category": "bloqueo", "name": "Ana", "email": "ana@test.com",
                   "subject": "No puedo entrar", "message": "Me dice que estoy bloqueada.",
                   "device_id": "dev_bloqueado", "account": "alumno_bit"}
    t1 = http_json("POST", "/api/support", ticket_body)
    expect_error("POST", "/api/support", {**ticket_body, "email": "sin-arroba"})
    expect_error("POST", "/api/support", {**ticket_body, "category": "spam"})
    saved_limit = _config.SUPPORT_MAX_TICKETS_PER_HOUR
    _config.SUPPORT_MAX_TICKETS_PER_HOUR = 1
    try:
        expect_error("POST", "/api/support", ticket_body, code=429)
    finally:
        _config.SUPPORT_MAX_TICKETS_PER_HOUR = saved_limit
    listing = http_json("GET", "/api/admin/support?status=abierto", token=token_admin2)
    assert listing["open_count"] >= 1 and listing["items"][0]["id"] == t1["ticket_id"]
    detail = http_json("GET", f"/api/admin/support/{t1['ticket_id']}", token=token_admin2)["ticket"]
    assert detail["active_block"]["kind"] == "device" and detail["message"].startswith("Me dice")
    assert detail["hint_user"]["username"] == "alumno_bit" and detail["user_id"] is None
    expect_error("POST", f"/api/admin/support/{t1['ticket_id']}", {"message": "Hola"}, token=token_admin2)
    done = http_json("POST", f"/api/admin/support/{t1['ticket_id']}",
                     {"message": "Ya lo revisamos.", "manual": True, "resolve": True}, token=token_admin2)
    assert done["ticket"]["status"] == "resuelto" and done["ticket"]["reply_list"][0]["delivery"] == "manual"
    reopened = http_json("PUT", f"/api/admin/support/{t1['ticket_id']}", {"status": "abierto"}, token=token_admin2)
    assert reopened["ticket"]["status"] == "abierto" and reopened["ticket"]["resolved_at"] is None
    expect_error("GET", "/api/admin/support", token=token_a1, code=403)
    print("   [OK] Tickets de soporte públicos con límite por IP; el admin responde, resuelve y reabre.")

    # 18.4 Con mail configurado: verificación al registrarse, restablecer la
    # clave, acuse de tickets y respuestas por mail.
    sent_mails = []
    _notifications.set_transport(lambda msg: sent_mails.append(msg))
    saved_mail = (_config.MAIL_ENABLED, _config.PUBLIC_BASE_URL, _config.MAIL_FROM)
    _config.MAIL_ENABLED, _config.PUBLIC_BASE_URL, _config.MAIL_FROM = True, "https://ide.test", "ide@test.com"

    def last_link(path):
        body = sent_mails[-1].get_content()
        match = re.search(r"https://ide\.test/" + path + r"\?token=([\w-]+)", body)
        assert match, body
        return match.group(1)

    try:
        reg = http_json("POST", "/api/auth/register", {
            "username": "verificar_u", "email": "verificar@test.com", "password": "Fuerte#2026x",
            "registration_code": CODE})
        assert reg.get("verification_required") and "token" not in reg
        assert sent_mails[-1]["To"] == "verificar@test.com"
        verify_token = last_link("verificar")
        err = expect_error("POST", "/api/auth/login", {"username": "verificar_u", "password": "Fuerte#2026x"},
                           code=403)
        assert err.get("email_unverified") is True
        http_json("POST", "/api/auth/resend-verification", {"identifier": "verificar@test.com"})
        expect_error("POST", "/api/auth/verify-email", {"token": verify_token})  # el anterior quedó inválido
        verify_token = last_link("verificar")
        http_json("POST", "/api/auth/verify-email", {"token": verify_token})
        expect_error("POST", "/api/auth/verify-email", {"token": verify_token})
        http_json("POST", "/api/auth/login", {"username": "verificar_u", "password": "Fuerte#2026x"})

        before = len(sent_mails)
        generic = http_json("POST", "/api/auth/forgot-password", {"identifier": "no_existe@test.com"})
        assert len(sent_mails) == before and "Si los datos" in generic["message"]
        http_json("POST", "/api/auth/forgot-password", {"identifier": "verificar@test.com"})
        reset_token = last_link("restablecer")
        assert http_json("GET", f"/api/auth/reset-password?token={reset_token}")["username"] == "verificar_u"
        expect_error("POST", "/api/auth/reset-password", {"token": reset_token, "new_password": "corta"})
        http_json("POST", "/api/auth/reset-password", {"token": reset_token, "new_password": "Nueva#Clave2026"})
        expect_error("POST", "/api/auth/reset-password", {"token": reset_token, "new_password": "Otra#Clave2026"})
        expect_error("POST", "/api/auth/login", {"username": "verificar_u", "password": "Fuerte#2026x"}, code=401)
        http_json("POST", "/api/auth/login", {"username": "verificar_u", "password": "Nueva#Clave2026"})

        before = len(sent_mails)
        # Las consultas sobre cada app tienen su categoría (Pampero SQL, Visualizador).
        t2 = http_json("POST", "/api/support", {**ticket_body, "email": "beto@test.com", "category": "pampero"})
        assert len(sent_mails) == before + 1 and sent_mails[-1]["To"] == "beto@test.com"
        replied = http_json("POST", f"/api/admin/support/{t2['ticket_id']}",
                            {"message": "Te respondemos por acá.", "resolve": True}, token=token_admin2)
        assert replied["ticket"]["reply_list"][0]["delivery"] == "sent"
        assert "Te respondemos por acá." in sent_mails[-1].get_content()

        def failing(_msg):
            raise OSError("smtp caído")
        _notifications.set_transport(failing)
        expect_error("POST", f"/api/admin/support/{t2['ticket_id']}", {"message": "Otra"},
                     token=token_admin2, code=502)
    finally:
        _notifications.set_transport(None)
        _config.MAIL_ENABLED, _config.PUBLIC_BASE_URL, _config.MAIL_FROM = saved_mail
    print("   [OK] Con mail: verificación de email, restablecer la clave por enlace de un uso, "
          "acuse de tickets y respuestas enviadas (o registradas como no enviadas).")
    # 19. Sandbox sin red y capacidad
    print("\n19. Probando aislamiento de red del sandbox y límites de capacidad...")
    from backend.apps.ide import capacity as _capacity, netfilter as _netfilter

    async def run_collect(token, path, code, until=("exit", "compile_error", "overloaded"), timeout=20):
        http_json("POST", "/api/files", {"path": path, "content": code}, token=token)
        msgs, output = [], ""
        async with websockets.connect(f"ws://127.0.0.1:{PORT}/ws?token={token}") as ws:
            await ws.recv()
            await ws.send(json.dumps({"action": "run", "active_file": path, "use_saved_version": True}))
            while True:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=timeout))
                msgs.append(msg)
                if msg["type"] == "stdout":
                    output += msg["data"]
                if msg["type"] in until:
                    return msgs, output

    # 19.1 Un programa no puede abrir conexiones de red (ni a la API local).
    assert _netfilter.AVAILABLE, f"El filtro de red no se pudo armar: {_netfilter.error}"
    net_code = (
        "#include <stdio.h>\n#include <string.h>\n#include <errno.h>\n#include <sys/socket.h>\n"
        "#include <netinet/in.h>\n#include <arpa/inet.h>\n#include <unistd.h>\n"
        "int main(void){ int s = socket(AF_INET, SOCK_STREAM, 0);\n"
        "  if (s < 0) { printf(\"RED_BLOQUEADA %s\\n\", strerror(errno)); return 0; }\n"
        "  struct sockaddr_in a = {0}; a.sin_family = AF_INET; a.sin_port = htons(" + str(PORT) + ");\n"
        "  inet_pton(AF_INET, \"127.0.0.1\", &a.sin_addr);\n"
        "  puts(connect(s, (struct sockaddr *)&a, sizeof a) == 0 ? \"RED_ABIERTA\" : \"SIN_CONEXION\");\n"
        "  close(s); return 0; }\n")
    _, out = await run_collect(token_a1, "seguridad/red.c", net_code)
    assert "RED_BLOQUEADA" in out, out
    print("   [OK] Los programas no pueden abrir conexiones de red (filtro seccomp).")

    # 19.2 Con todos los lugares ocupados, ejecutar avisa sobrecarga.
    token_b = http_json("POST", "/api/auth/login", {"username": "bitacora_u", "password": "Fuerte#2026x"})["token"]
    wait_code = "#include <stdio.h>\nint main(void){ int n; if (scanf(\"%d\", &n) == 1) printf(\"%d\\n\", n); return 0; }\n"
    http_json("POST", "/api/files", {"path": "seguridad/espera.c", "content": wait_code}, token=token_a1)
    saved_runs = _config.MAX_CONCURRENT_RUNS
    _config.MAX_CONCURRENT_RUNS = 1
    try:
        async with websockets.connect(f"ws://127.0.0.1:{PORT}/ws?token={token_a1}") as ws_a:
            await ws_a.recv()
            await ws_a.send(json.dumps({"action": "run", "active_file": "seguridad/espera.c",
                                        "use_saved_version": True}))
            while True:
                msg = json.loads(await asyncio.wait_for(ws_a.recv(), timeout=20))
                if msg.get("type") == "status" and msg.get("status") == "running":
                    break
            msgs, _ = await run_collect(token_b, "seguridad/otro.c", "int main(void){ return 0; }\n")
            assert any(m["type"] == "overloaded" for m in msgs), msgs
            await ws_a.send(json.dumps({"action": "stop"}))
    finally:
        _config.MAX_CONCURRENT_RUNS = saved_runs
    assert _capacity.OVERLOADS["runs"] >= 1
    print("   [OK] Sin lugar para más programas se responde 'sistema sobrecargado'.")

    # 19.3 Cola de compilación: espera y, si se vence, rechaza.
    saved_compiles = _config.MAX_CONCURRENT_COMPILES
    _config.MAX_CONCURRENT_COMPILES = 1
    try:
        gate = _capacity.CompileGate()
        assert await gate.acquire(1)
        assert not await gate.acquire(0.2)
        later = asyncio.ensure_future(gate.acquire(2))
        await asyncio.sleep(0.1)
        await gate.release()
        assert await later and gate.active == 1
    finally:
        _config.MAX_CONCURRENT_COMPILES = saved_compiles
    print("   [OK] La cola de compilación espera su turno y vence si no se libera.")

    # 19.4 Pool de la base agotado: la API espera y responde 503 overloaded.
    if EMBEDDED_APP is not None:
        server_db = EMBEDDED_APP.settings["db"]
        slots = server_db._pool_slots()
        saved_timeout = _config.DB_POOL_TIMEOUT_SECONDS
        _config.DB_POOL_TIMEOUT_SECONDS = 1
        taken = 0
        try:
            while slots.acquire(blocking=False):
                taken += 1
            assert server_db.pool_in_use() == _config.DB_POOL_MAX
            try:
                http_json("GET", "/api/files", token=token_a1)
                raise AssertionError("Con el pool agotado la API no respondió 503.")
            except urllib.error.HTTPError as e:
                body = json.loads(e.read())
                assert e.code == 503 and body.get("overloaded") is True, (e.code, body)
        finally:
            for _ in range(taken):
                slots.release()
            _config.DB_POOL_TIMEOUT_SECONDS = saved_timeout
        http_json("GET", "/api/files", token=token_a1)
        print("   [OK] Con el pool de la base agotado se responde 503 'sobrecargado' y después se recupera.")

    # 19.5 Límite de terminales por usuario.
    saved_ws = _config.MAX_WS_PER_USER
    _config.MAX_WS_PER_USER = 1
    try:
        async with websockets.connect(f"ws://127.0.0.1:{PORT}/ws?token={token_b}") as first:
            await first.recv()
            async with websockets.connect(f"ws://127.0.0.1:{PORT}/ws?token={token_b}") as second:
                try:
                    await asyncio.wait_for(second.recv(), timeout=5)
                    raise AssertionError("Se aceptó una terminal de más.")
                except websockets.exceptions.ConnectionClosed as e:
                    assert e.rcvd.code == 4429, e
    finally:
        _config.MAX_WS_PER_USER = saved_ws
    print("   [OK] Un usuario no puede abrir más terminales que MAX_WS_PER_USER.")

    # 19.6 Panel de estado del sistema (solo administradores).
    st = http_json("GET", "/api/admin/system", token=token_admin2)
    assert st["level"] in ("normal", "exigido", "sobrecargado")
    assert st["sandbox"]["network_filter"] is True
    assert st["metrics"]["runs"]["limit"] == _config.MAX_CONCURRENT_RUNS
    assert st["metrics"]["database"]["max_connections"] >= 1
    assert st["overloads"]["runs"] >= 1 and st["level"] == "sobrecargado"
    try:
        http_json("GET", "/api/admin/system", token=token_a1)
        raise AssertionError("Un estudiante vio el estado del sistema.")
    except urllib.error.HTTPError as e:
        assert e.code == 403
    print("   [OK] Estado del sistema disponible solo para administradores.")

    # 20. Plataforma asado: apps por usuario, registro y app Soporte
    print("\n20. Probando la plataforma asado (apps, registro y Soporte)...")
    # 20.1 Catálogo de apps: público sin sesión, habilitadas con sesión.
    catalog = http_json("GET", "/api/apps")["apps"]
    ide = [a for a in catalog if a["id"] == "ide"][0]
    assert ide["guest"] is True and ide["enabled"] is False and "admin_path" not in ide
    # Soporte es una función general de la plataforma, no una app de la portada.
    assert {a["id"]: a["platform_feature"] for a in catalog} == with_gateway_apps({"ide": False, "soporte": True})
    mine = {a["id"]: a["enabled"] for a in http_json("GET", "/api/apps", token=token_a1)["apps"]}
    assert mine == with_gateway_apps({"ide": True, "soporte": True}), mine
    admin_apps = http_json("GET", "/api/apps", token=token_admin2)
    assert admin_apps["is_admin"] and all(a["enabled"] for a in admin_apps["apps"])
    # Pampero SQL todavía no tiene administración propia (se administra desde asado).
    assert all(a.get("admin_path") for a in admin_apps["apps"] if a["id"] in ("ide", "soporte"))
    print("   [OK] Catálogo de apps: público, por usuario (las que eligió el admin al crearla) y completo para admins.")

    # 20.2 Sin la app IDE habilitada no hay archivos ni terminal; los invitados siempre entran.
    alumno_bit = http_json("GET", "/api/admin/users?q=alumno_bit", token=token_admin2)["users"][0]
    assert sorted(alumno_bit["apps"]) == ["ide", "soporte"]
    http_json("PUT", "/api/admin/users/apps", {"user_id": alumno_bit["id"], "app": "ide", "enabled": False},
              token=token_admin2)
    err = expect_error("GET", "/api/files", token=token_a1, code=403)
    assert err.get("app_disabled") is True
    try:
        async with websockets.connect(f"ws://127.0.0.1:{PORT}/ws?token={token_a1}") as ws_off:
            await asyncio.wait_for(ws_off.recv(), timeout=5)
            raise AssertionError("El WebSocket aceptó a un usuario sin la app IDE.")
    except websockets.exceptions.ConnectionClosed as e:
        assert e.rcvd.code == 4403, e
    http_json("PUT", "/api/admin/users/apps", {"user_id": alumno_bit["id"], "app": "ide", "enabled": True},
              token=token_admin2)
    http_json("GET", "/api/files", token=token_a1)
    expect_error("PUT", "/api/admin/users/apps", {"user_id": alumno_bit["id"], "app": "otra", "enabled": True},
                 token=token_admin2)
    print("   [OK] Una cuenta sin la app IDE no accede a archivos ni a la terminal; se vuelve a habilitar.")

    # 20.3 Registro: código exigido o no según el ajuste del panel; la cuenta nace con sus apps.
    settings = http_json("GET", "/api/admin/settings", token=token_admin2)["settings"]
    assert settings["registration_requires_code"] is True
    assert http_json("GET", "/api/config")["registration_requires_code"] is True
    expect_error("POST", "/api/auth/register", {"username": "sin_codigo", "email": "sin_codigo@test.com",
                                                "password": "Fuerte#2026x"})
    http_json("PUT", "/api/admin/settings", {"registration_requires_code": False}, token=token_admin2)
    try:
        assert http_json("GET", "/api/config")["registration_requires_code"] is False
        reg = http_json("POST", "/api/auth/register", {"username": "sin_codigo", "email": "sin_codigo@test.com",
                                                       "password": "Fuerte#2026x"})
        new_apps = {a["id"]: a["enabled"] for a in http_json("GET", "/api/apps", token=reg["token"])["apps"]}
        # Ninguna app nace habilitada: solo Soporte, que es de la plataforma.
        assert new_apps == with_gateway_apps({"ide": False, "soporte": True}), new_apps
        expect_error("GET", "/api/files", token=reg["token"], code=403)
        expect_error("POST", "/api/auth/register", {"username": "codigo_malo", "email": "codigo_malo@test.com",
                                                    "password": "Fuerte#2026x", "registration_code": "no-existe"})
    finally:
        http_json("PUT", "/api/admin/settings", {"registration_requires_code": True}, token=token_admin2)
    expect_error("PUT", "/api/admin/settings", {"registration_requires_code": "si"}, token=token_admin2)
    expect_error("GET", "/api/admin/settings", token=token_a1, code=403)
    print("   [OK] Registro con o sin código según el panel; las cuentas nuevas solo tienen Soporte.")

    # 20.4 App Soporte: cada usuario ve solo sus consultas, con las respuestas.
    sent = http_json("POST", "/api/support", {"category": "consulta", "name": "Alumno", "email": "bit@test.com",
                                              "subject": "Duda", "message": "¿Cómo compilo?"}, token=token_a1)
    http_json("POST", f"/api/admin/support/{sent['ticket_id']}",
              {"message": "Con el botón Ejecutar.", "manual": True}, token=token_admin2)
    mine_t = http_json("GET", "/api/support/mine", token=token_a1)["tickets"]
    assert [t["id"] for t in mine_t] == [sent["ticket_id"]]
    assert mine_t[0]["reply_list"][0]["message"] == "Con el botón Ejecutar." and "ip" not in mine_t[0]
    assert http_json("GET", "/api/support/mine", token=token_b)["tickets"] == []
    expect_error("GET", "/api/support/mine", code=401)
    print("   [OK] App Soporte: cada usuario ve sus consultas y las respuestas.")

    # 21. Códigos de acceso por aplicación y códigos de invitado por app
    print("\n21. Probando los códigos de acceso y de invitado por aplicación...")
    # 21.1 Ninguna app nace habilitada: ya no hay ajuste "exige código" por app.
    admin_apps = {a["id"]: a for a in http_json("GET", "/api/admin/apps", token=token_admin2)["apps"]}
    assert "requires_code" not in admin_apps["ide"] and admin_apps["soporte"]["platform_feature"] is True
    expect_error("PUT", "/api/admin/apps", {"app": "ide", "requires_code": False}, token=token_admin2, code=405)
    expect_error("GET", "/api/admin/apps", token=token_a1, code=403)
    # El admin elige las apps al crear la cuenta (solo apps habilitables).
    expect_error("POST", "/api/admin/users", {"username": "alta_mala", "email": "alta_mala@test.com",
                                              "password": "Fuerte#2026x", "apps": ["soporte"]}, token=token_admin2)
    http_json("POST", "/api/admin/users", {"username": "alta_sin_apps", "email": "alta_sin@test.com",
                                           "password": "Fuerte#2026x"}, token=token_admin2)
    assert sorted(http_json("GET", "/api/admin/users?q=alta_sin_apps", token=token_admin2)["users"][0]["apps"]) == ["soporte"]
    http_json("PUT", "/api/admin/settings", {"registration_requires_code": False}, token=token_admin2)
    try:
        # 21.2 La cuenta nueva solo tiene Soporte.
        def new_account(name):
            return http_json("POST", "/api/auth/register", {"username": name, "email": f"{name}@test.com",
                                                            "password": "Fuerte#2026x"})["token"]
        tok_c1 = new_account("codigo_uno")
        assert http_json("GET", "/api/auth/me", token=tok_c1)
        apps_c1 = {a["id"]: a["enabled"] for a in http_json("GET", "/api/apps", token=tok_c1)["apps"]}
        assert apps_c1 == with_gateway_apps({"ide": False, "soporte": True}), apps_c1
        expect_error("GET", "/api/files", token=tok_c1, code=403)
        # El alumno que ya tenía el IDE lo conserva.
        http_json("GET", "/api/files", token=token_a1)
        print("   [OK] Ninguna app se habilita sola en las cuentas nuevas (registro o alta); las existentes la conservan.")

        # 21.3 Códigos de acceso: se guardan en mayúsculas, con cupo y vigencia.
        http_json("POST", "/api/admin/app-codes", {"app": "ide", "code": "prog1-2027", "max_uses": 1,
                                                   "description": "Programación I"}, token=token_admin2)
        expect_error("POST", "/api/admin/app-codes", {"app": "ide", "code": "PROG1-2027"}, token=token_admin2, code=409)
        expect_error("POST", "/api/admin/app-codes", {"app": "soporte", "code": "SOPORTE-1"}, token=token_admin2)
        expect_error("POST", "/api/admin/app-codes", {"app": "ide", "code": "corto"}, token=token_admin2)
        expect_error("POST", "/api/admin/app-codes", {"app": "ide", "code": "VENCIDO-1", "expires_at": "2020-01-01"},
                     token=token_admin2)
        expect_error("POST", "/api/apps/redeem", {"code": "NO-EXISTE"}, token=tok_c1)
        redeemed = http_json("POST", "/api/apps/redeem", {"code": " prog1-2027 "}, token=tok_c1)
        assert redeemed["app"]["id"] == "ide" and redeemed["already"] is False
        http_json("GET", "/api/files", token=tok_c1)
        assert http_json("POST", "/api/apps/redeem", {"code": "PROG1-2027"}, token=tok_c1)["already"] is True
        code_row = [c for c in http_json("GET", "/api/admin/app-codes?app=ide", token=token_admin2)["codes"]
                    if c["code"] == "PROG1-2027"][0]
        assert code_row["uses"] == 1 and code_row["max_uses"] == 1
        tok_c2 = new_account("codigo_dos")
        err = expect_error("POST", "/api/apps/redeem", {"code": "PROG1-2027"}, token=tok_c2)
        assert "límite" in err["error"], err
        print("   [OK] Canje de códigos: habilita la app, no se consume dos veces y respeta el cupo.")

        # 21.4 Vencido, desactivado y app quitada por un administrador.
        http_json("POST", "/api/admin/app-codes", {"app": "ide", "code": "PROG1-VENCE", "expires_at": "2099-12-31"},
                  token=token_admin2)
        with db_logs.connection() as conn:
            conn.cursor().execute("UPDATE app_access_codes SET expires_at = LOCALTIMESTAMP - INTERVAL '1 day' "
                                  "WHERE code = 'PROG1-VENCE'")
        assert "venció" in expect_error("POST", "/api/apps/redeem", {"code": "PROG1-VENCE"}, token=tok_c2)["error"]
        http_json("POST", "/api/admin/app-codes", {"app": "ide", "code": "PROG1-PERM"}, token=token_admin2)
        perm = [c for c in http_json("GET", "/api/admin/app-codes", token=token_admin2)["codes"]
                if c["code"] == "PROG1-PERM"][0]
        assert perm["expires_at"] is None and perm["max_uses"] is None
        http_json("PATCH", "/api/admin/app-codes", {"id": perm["id"], "active": False}, token=token_admin2)
        expect_error("POST", "/api/apps/redeem", {"code": "PROG1-PERM"}, token=tok_c2)
        http_json("PATCH", "/api/admin/app-codes", {"id": perm["id"], "active": True}, token=token_admin2)
        c2 = http_json("GET", "/api/admin/users?q=codigo_dos", token=token_admin2)["users"][0]
        http_json("PUT", "/api/admin/users/apps", {"user_id": c2["id"], "app": "ide", "enabled": False},
                  token=token_admin2)
        assert "administración" in expect_error("POST", "/api/apps/redeem", {"code": "PROG1-PERM"},
                                                token=tok_c2)["error"]
        http_json("PUT", "/api/admin/users/apps", {"user_id": c2["id"], "app": "ide", "enabled": True},
                  token=token_admin2)
        expect_error("POST", "/api/apps/redeem", {"code": "PROG1-PERM"}, code=401)
        print("   [OK] Códigos vencidos, desactivados o de apps quitadas por un administrador no habilitan nada.")

        # 21.5 Demasiados códigos incorrectos: hay que esperar.
        tok_c3 = new_account("codigo_tres")
        for i in range(10):
            expect_error("POST", "/api/apps/redeem", {"code": f"MALO-{i:04d}"}, token=tok_c3)
        expect_error("POST", "/api/apps/redeem", {"code": "PROG1-PERM"}, token=tok_c3, code=429)
        print("   [OK] Límite de intentos fallidos al probar códigos de acceso.")
    finally:
        http_json("PUT", "/api/admin/settings", {"registration_requires_code": True}, token=token_admin2)

    # 21.6 Códigos de invitado: de la plataforma, por app y con vigencia.
    expect_error("POST", "/api/admin/guest-codes", {"app": "soporte", "code": "INV-SOP", "max_uses": 3},
                 token=token_admin2)
    expect_error("POST", "/api/admin/guest-codes", {"app": "ide", "code": "INV-SIN-CUPO"}, token=token_admin2)
    http_json("POST", "/api/admin/guest-codes", {"app": "ide", "code": "inv-app", "max_uses": 3,
                                                 "expires_at": "2099-12-31"}, token=token_admin2)
    inv = [c for c in http_json("GET", "/api/admin/guest-codes", token=token_admin2)["guest_codes"]
           if c["code"] == "INV-APP"][0]
    assert inv["app"] == "ide" and inv["expires_at"].startswith("2099-12-31")
    try:  # La ruta vieja del IDE ya no existe (404 sin cuerpo JSON).
        http_json("GET", "/api/ide/admin/guest-codes", token=token_admin2)
        raise AssertionError("La ruta vieja de códigos de invitado sigue respondiendo.")
    except urllib.error.HTTPError as e:
        assert e.code == 404, e.code
    expect_error("POST", "/api/auth/guest-login", {"guest_code": "INV-APP", "device_id": "dev_app", "app": "soporte"})
    g = http_json("POST", "/api/auth/guest-login", {"guest_code": "INV-APP", "device_id": "dev_app", "app": "ide"})
    assert g["user"]["guest_app"] == "ide"
    g_apps = {a["id"]: a["enabled"] for a in http_json("GET", "/api/apps", token=g["token"])["apps"]}
    assert g_apps == with_gateway_apps({"ide": True, "soporte": False}), g_apps
    http_json("GET", "/api/files", token=g["token"])
    expect_error("POST", "/api/apps/redeem", {"code": "PROG1-PERM"}, token=g["token"], code=403)
    print("   [OK] Códigos de invitado por aplicación, administrados desde asado.")

    # 22. Cursos de la plataforma: varios por estudiante, códigos y archivo
    print("\n22. Probando los cursos de la plataforma (varios cursos, códigos y archivo)...")
    expect_error("POST", "/api/admin/courses", {"name": "X", "short_name": "x_mal", "year": 2027,
                                                "period": "semestre"}, token=token_admin2)
    expect_error("POST", "/api/admin/courses", {"name": "X", "short_name": "x_mal", "year": 1999,
                                                "period": "1c"}, token=token_admin2)
    c_prog = http_json("POST", "/api/admin/courses", {"name": "Programación 22", "short_name": "prog_22",
                                                      "year": 2027, "period": "1c"}, token=token_admin2)["course"]
    c_bd = http_json("POST", "/api/admin/courses", {"name": "Bases de Datos 22", "short_name": "bd_22",
                                                    "year": 2027, "period": "2c"}, token=token_admin2)["course"]
    assert c_bd["period_label"] == "2.º cuatrimestre" and c_bd["archived"] is False
    users22 = {}
    for name, role in (("doc22", "teacher"), ("est22", "student"), ("est22b", "student")):
        users22[name] = http_json("POST", "/api/admin/users", {
            "username": name, "email": f"{name}@test.com", "password": "Clave-Curso-2027", "role": role,
            "apps": ["ide"],
        }, token=token_admin2)["user"]["id"]
    tok22 = {name: http_json("POST", "/api/auth/login", {"username": name, "password": "Clave-Curso-2027"})["token"]
             for name in users22}
    http_json("POST", "/api/admin/courses/teachers", {"course_id": c_bd["id"], "user_id": users22["doc22"]},
              token=token_admin2)
    http_json("POST", "/api/admin/courses/students", {"course_id": c_prog["id"], "user_id": users22["est22"]},
              token=token_admin2)
    print("   [OK] Cursos con año y período lectivo; período o año inválidos rechazados.")

    # 22.1 Código de curso: vence al fin del período, tiene cupo y no se consume dos veces.
    codes = http_json("POST", "/api/admin/courses/codes", {"course_id": c_bd["id"], "code": "bd22-k1",
                                                           "max_uses": 1}, token=token_admin2)["codes"]
    assert codes[0]["code"] == "BD22-K1" and codes[0]["expires_at"].startswith("2027-12-31"), codes
    expect_error("POST", "/api/courses/join", {"code": "NO-EXISTE-22"}, token=tok22["est22"])
    expect_error("POST", "/api/courses/join", {"code": "BD22-K1"}, token=tok22["doc22"], code=403)
    joined = http_json("POST", "/api/courses/join", {"code": "bd22-k1"}, token=tok22["est22"])
    assert joined["already"] is False and joined["course"]["id"] == c_bd["id"]
    assert http_json("POST", "/api/courses/join", {"code": "BD22-K1"}, token=tok22["est22"])["already"] is True
    full = expect_error("POST", "/api/courses/join", {"code": "BD22-K1"}, token=tok22["est22b"])
    assert "límite de usos" in full["error"], full
    print("   [OK] Código de curso: suma al estudiante, respeta el cupo y vence con el período.")

    # 22.1b Un solo campo de códigos y "Mis cursos" solo para quien tiene cursos.
    users22["est22c"] = http_json("POST", "/api/admin/users", {
        "username": "est22c", "email": "est22c@test.com", "password": "Clave-Curso-2027", "role": "student",
    }, token=token_admin2)["user"]["id"]
    tok22["est22c"] = http_json("POST", "/api/auth/login",
                                {"username": "est22c", "password": "Clave-Curso-2027"})["token"]
    def has_courses(name):
        return http_json("GET", "/api/apps", token=tok22[name])["has_courses"]
    assert has_courses("est22c") is False and has_courses("est22") is True and has_courses("doc22") is True
    assert http_json("GET", "/api/apps", token=token_admin2)["has_courses"] is False
    c_uni = http_json("POST", "/api/admin/courses", {"name": "Campo único 22", "short_name": "uni_22",
                                                     "year": 2027, "period": "anual"}, token=token_admin2)["course"]
    http_json("POST", "/api/admin/courses/codes", {"course_id": c_uni["id"], "code": "UNICO-22"}, token=token_admin2)
    via_field = http_json("POST", "/api/apps/redeem", {"code": "unico-22"}, token=tok22["est22c"])
    assert via_field["kind"] == "course" and via_field["course"]["id"] == c_uni["id"], via_field
    assert "app" not in via_field and has_courses("est22c") is True
    # Un docente no se suma a cursos con código; un código inexistente sigue siendo inválido.
    expect_error("POST", "/api/apps/redeem", {"code": "UNICO-22"}, token=tok22["doc22"])
    bad = expect_error("POST", "/api/apps/redeem", {"code": "NADA-22"}, token=tok22["est22c"])
    assert "no es válido" in bad["error"], bad
    # Los códigos de app y de curso no pueden repetirse entre sí.
    expect_error("POST", "/api/admin/app-codes", {"app": "ide", "code": "unico-22"}, token=token_admin2, code=409)
    expect_error("POST", "/api/admin/courses/codes", {"course_id": c_uni["id"], "code": "PROG1-PERM"},
                 token=token_admin2, code=409)
    print("   [OK] Un solo campo de códigos (app o curso) y \"Mis cursos\" solo con cursos.")

    # 22.2 Varios cursos por estudiante, para él y para el docente.
    mine22 = http_json("GET", "/api/courses/mine", token=tok22["est22"])["courses"]
    assert {c["short_name"] for c in mine22} == {"prog_22", "bd_22"}, mine22
    doc_view = http_json("GET", "/api/courses/mine", token=tok22["doc22"])["courses"]
    assert [c["short_name"] for c in doc_view] == ["bd_22"]
    assert doc_view[0]["students"][0]["username"] == "est22" and doc_view[0]["students"][0]["joined_with_code"]
    csv22 = http_json("POST", "/api/admin/courses/csv",
                      {"csv": "email,curso_nombre_corto\nest22b@test.com,prog_22\nest22b@test.com,bd_22\n"},
                      token=token_admin2)
    assert csv22["enrolled"] == 2 and not csv22["errors"], csv22
    print("   [OK] Un estudiante puede estar en varios cursos (código, administrador y CSV).")

    # 22.3 Compartir eligiendo el curso: solo lo ven los docentes de ese curso.
    http_json("GET", "/api/files", token=tok22["est22"])
    no_course = expect_error("POST", "/api/shared-files", {"path": "templates/saludo.c"}, token=tok22["est22"])
    assert len(no_course["courses"]) == 2, no_course
    http_json("POST", "/api/shared-files", {"path": "templates/saludo.c", "course_id": c_prog["id"]},
              token=tok22["est22"])
    assert http_json("GET", "/api/shared-files", token=tok22["doc22"])["courses"] == []
    http_json("POST", "/api/shared-files", {"path": "templates/saludo.c", "course_id": c_bd["id"]},
              token=tok22["est22"])
    seen = http_json("GET", "/api/shared-files", token=tok22["doc22"])["courses"]
    assert seen[0]["id"] == c_bd["id"] and seen[0]["students"][0]["files"][0]["path"] == "templates/saludo.c"
    st_files = http_json("GET", "/api/shared-files", token=tok22["est22"])["files"]
    assert sorted(st_files[0]["course_ids"]) == sorted([c_prog["id"], c_bd["id"]]), st_files
    http_json("POST", "/api/shared-files", {"path": "templates/saludo.c", "action": "unshare",
                                            "course_id": c_bd["id"]}, token=tok22["est22"])
    assert http_json("GET", "/api/shared-files", token=tok22["doc22"])["courses"] == []
    st_files = http_json("GET", "/api/shared-files", token=tok22["est22"])["files"]
    assert st_files[0]["course_ids"] == [c_prog["id"]], st_files
    print("   [OK] El estudiante elige con qué curso comparte; cada docente ve solo lo de sus cursos.")

    # 22.4 Curso archivado: solo lectura.
    http_json("POST", "/api/shared-files", {"path": "templates/saludo.c", "course_id": c_bd["id"]},
              token=tok22["est22"])
    archived = http_json("PUT", "/api/admin/courses", {"id": c_bd["id"], "archived": True},
                         token=token_admin2)["course"]
    assert archived["archived"] is True
    http_json("GET", f"/api/shared-files/content?student_id={users22['est22']}&path=templates/saludo.c",
              token=tok22["doc22"])
    assert http_json("GET", "/api/shared-files", token=tok22["doc22"])["courses"][0]["archived"] is True
    assert http_json("GET", "/api/courses/mine", token=tok22["doc22"])["courses"][0]["archived"] is True
    expect_error("POST", "/api/shared-files", {"path": "templates/descuento.c", "course_id": c_bd["id"]},
                 token=tok22["est22"])
    expect_error("POST", "/api/courses/student-password",
                 {"student_id": users22["est22"], "new_password": "Otra-Clave-2027"}, token=tok22["doc22"], code=403)
    expect_error("POST", "/api/admin/courses/students", {"course_id": c_bd["id"], "user_id": users22["est22b"]},
                 token=token_admin2)
    expect_error("POST", "/api/admin/courses/codes", {"course_id": c_bd["id"], "code": "BD22-K2"},
                 token=token_admin2)
    http_json("PUT", "/api/admin/courses", {"id": c_bd["id"], "archived": False}, token=token_admin2)
    assert http_json("POST", "/api/courses/student-password",
                     {"student_id": users22["est22"], "new_password": "Otra-Clave-2027"},
                     token=tok22["doc22"])["status"] == "ok"
    print("   [OK] Curso archivado: el docente consulta, pero no restablece claves ni se comparte o inscribe nada.")

    # 22.5 Quitar al estudiante de un curso borra solo lo compartido con ese curso.
    http_json("DELETE", f"/api/admin/courses/students?course_id={c_bd['id']}&user_id={users22['est22']}",
              token=token_admin2)
    assert http_json("GET", "/api/shared-files", token=tok22["doc22"])["courses"] == []
    detail = http_json("GET", f"/api/admin/courses?course_id={c_prog['id']}", token=token_admin2)["course"]
    assert {s["username"] for s in detail["students"]} == {"est22", "est22b"}
    candidates = http_json("GET", f"/api/admin/courses/students?course_id={c_prog['id']}",
                           token=token_admin2)["students"]
    assert "est22" not in {s["username"] for s in candidates}
    print("   [OK] Al quitar a un estudiante de un curso se borra solo lo compartido con ese curso.")

    # 23. Gateway de apps (docs/GATEWAY_APPS.md)
    print("\n23. Probando el gateway de apps (identidad firmada, acceso y cupo de invitados)...")
    await test_gateway(token_admin2, expect_error)

    if WITH_PAMPERO:
        print("\n24. Probando Pampero SQL de punta a punta (backend real y base pampero)...")
        await test_pampero_sql(token_admin2, expect_error)

    if WITH_VISUALIZADOR:
        print("\n25. Probando Visualizador Algoritmos y Estructuras de punta a punta...")
        await test_visualizador_ae(token_admin2, expect_error)

    print("\n==================================================")
    print("  ¡TODAS LAS PRUEBAS PASARON EXITOSAMENTE! (100%)")
    print("==================================================\n")

if __name__ == "__main__":
    asyncio.run(run_tests())

#!/usr/bin/env python3
"""
Herramienta de administración del IDE Online C23.

Se usa desde ./gestionar.sh y ./start_docker.sh (dentro del contenedor de la
API) o directamente en desarrollo:

    python3 manage.py hay-admin
    python3 manage.py crear-admin --usuario admin --email admin@ejemplo.com
    python3 manage.py reset-password --usuario jperez
    python3 manage.py listar-usuarios --rol admin
    python3 manage.py cerrar-sesiones --usuario jperez
    python3 manage.py inscribir-csv < inscripciones.csv
    python3 manage.py listar-codigos
    python3 manage.py crear-codigo --codigo "cursadA_2028*" --descripcion "Cursada 2028"
    python3 manage.py desactivar-codigo --codigo "cursadA_2027*"
    python3 manage.py auditoria-claves [--usuario jperez]

Las contraseñas se piden por teclado (sin eco) o se leen de la entrada
estándar con --password-stdin; nunca se pasan como argumento para que no
queden en el historial ni en la lista de procesos.
"""

import argparse
import datetime
import getpass
import sys

from backend import config
from backend.database import Database
from backend.database.registration_codes import registration_code_error
from backend.platform.enrollment_csv import EXPECTED_COLUMNS, MAX_CSV_BYTES, enroll_from_csv
from backend.platform.handlers.auth import validate_identity
from backend.security import validate_password_strength
from backend.sessions import sessions


def read_password(args, username: str, email: str) -> str:
    # La contraseña nunca se recibe como argumento de línea de comandos:
    # quedaría en el historial de la shell y en `ps`. Se lee por teclado
    # (getpass, sin eco) o por stdin cuando la pasa otro script.
    if args.password_stdin:
        password = sys.stdin.readline().rstrip("\n")
    else:
        password = getpass.getpass("Nueva contraseña: ")
        if getpass.getpass("Repetir contraseña: ") != password:
            sys.exit("Error: las contraseñas no coinciden.")
    # Se aplica exactamente la misma política que en la API web.
    error = validate_password_strength(password, username, email)
    if error:
        sys.exit(f"Error: {error}")
    return password


def cmd_hay_admin(db, args) -> int:
    count = db.count_users_with_role("admin")
    print(f"Administradores: {count}")
    return 0 if count > 0 else 1


def cmd_crear_admin(db, args) -> int:
    username = args.usuario.strip()
    email = args.email.strip().lower()
    error = validate_identity(username, email)
    if error:
        sys.exit(f"Error: {error}")
    if db.user_identity_in_use(username, email):
        sys.exit(f"Error: el usuario o email ya existe. Usá 'reset-password --usuario {username}'.")
    password = read_password(args, username, email)
    db.create_user(username, email, password, role="admin")
    print(f"Administrador '{username}' creado.")
    return 0


def _find_user(db, identifier: str) -> dict:
    user = db.get_user_by_username(identifier.strip())
    if not user:
        sys.exit(f"Error: no existe el usuario '{identifier}'.")
    return user


def cmd_reset_password(db, args) -> int:
    # Cambio desde la consola: se registra en la auditoría con actor=None
    # (actor_role "consola") para distinguirlo de docentes/administradores.
    user = _find_user(db, args.usuario)
    password = read_password(args, user["username"], user["email"])
    db.set_user_password(user["id"], password)
    # Cerrar sesiones abiertas: si la cuenta estaba comprometida, el
    # atacante queda fuera de inmediato.
    closed = sessions.invalidate_user(user["id"])
    db.record_password_reset(user, None, "consola")
    print(f"Contraseña de '{user['username']}' actualizada. Sesiones cerradas: {closed}.")
    return 0


def cmd_cerrar_sesiones(db, args) -> int:
    user = _find_user(db, args.usuario)
    closed = sessions.invalidate_user(user["id"])
    print(f"Sesiones cerradas de '{user['username']}': {closed}.")
    return 0


def cmd_listar_usuarios(db, args) -> int:
    users = db.list_users("", args.rol or "")
    if not users:
        print("No hay usuarios.")
        return 0
    print(f"{'ID':>5}  {'USUARIO':<24} {'ROL':<8} {'EMAIL':<32} ÚLTIMO LOGIN")
    for u in users:
        print(f"{u['id']:>5}  {u['username']:<24} {u['role']:<8} {u['email']:<32} {u['last_login'] or '-'}")
    return 0


def cmd_inscribir_csv(db, args) -> int:
    # Se lee como bytes y con un byte de más: si supera el máximo, se detecta
    # sin cargar un archivo enorme en memoria.
    raw = sys.stdin.buffer.read(MAX_CSV_BYTES + 1)
    if len(raw) > MAX_CSV_BYTES:
        sys.exit("Error: el CSV supera el tamaño máximo (1 MB).")
    # Excel en español suele guardar Latin-1; se acepta como respaldo.
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")
    if not text.strip():
        sys.exit(f"Error: el CSV está vacío. Columnas esperadas: {EXPECTED_COLUMNS}.")

    result = enroll_from_csv(db, text)
    print(f"Filas procesadas: {result['processed']}")
    print(f"Inscriptos:       {result['enrolled']}")
    print(f"Ya inscriptos:    {result['already']}")
    print(f"Errores:          {len(result['errors'])}")
    for err in result["errors"]:
        print(f"  Línea {err['line']}: {err['message']}")
    # Código de salida 1 si hubo errores, para poder usarlo en scripts/cron.
    return 1 if result["errors"] else 0


def cmd_listar_codigos(db, args) -> int:
    codes = db.list_registration_codes()
    if not codes:
        print("No hay códigos de registro: nadie puede registrarse por su cuenta.")
        return 0
    print(f"{'CÓDIGO':<24} {'ESTADO':<9} {'USOS':>9}  {'VENCE':<20} DESCRIPCIÓN")
    for c in codes:
        uses = f"{c['uses']}/{c['max_uses']}" if c["max_uses"] is not None else str(c["uses"])
        state = "activo" if c["active"] else "inactivo"
        print(f"{c['code']:<24} {state:<9} {uses:>9}  {(c['expires_at'] or '-')[:19]:<20} {c['description']}")
    return 0


def cmd_crear_codigo(db, args) -> int:
    code = args.codigo.strip()
    code_error = registration_code_error(code)
    if code_error:
        sys.exit(f"Error: {code_error}")
    if args.max_usos is not None and args.max_usos < 1:
        sys.exit("Error: --max-usos debe ser mayor que cero.")
    expires = None
    # Fecha ISO (AAAA-MM-DD) validada por datetime; se guarda como fecha sin
    # hora, por lo que vence al comenzar ese día.
    if args.vence:
        try:
            expires = datetime.date.fromisoformat(args.vence).isoformat()
        except ValueError:
            sys.exit("Error: --vence debe tener el formato AAAA-MM-DD.")
    # La PK de la tabla impide duplicados; se avisa cómo reactivar uno
    # existente en lugar de fallar sin explicación.
    if not db.create_registration_code(code, args.descripcion, expires, args.max_usos):
        sys.exit(f"Error: el código '{code}' ya existe. Usá 'activar-codigo' si estaba desactivado.")
    print(f"Código '{code}' creado.")
    return 0


def cmd_cambiar_codigo(active: bool):
    def run(db, args) -> int:
        if not db.set_registration_code_active(args.codigo.strip(), active):
            sys.exit(f"Error: no existe el código '{args.codigo}'.")
        print(f"Código '{args.codigo}' {'activado' if active else 'desactivado'}.")
        return 0
    return run


def cmd_auditoria_claves(db, args) -> int:
    target_id = None
    if args.usuario:
        target_id = _find_user(db, args.usuario)["id"]
    rows = db.list_password_resets(target_id, limit=args.limite)
    if not rows:
        print("No hay cambios de contraseña registrados.")
        return 0
    print(f"{'FECHA':<20} {'USUARIO':<20} {'CAMBIADA POR':<20} {'ROL':<9} {'CURSO':<14} IP")
    for r in rows:
        print(f"{r['created_at'][:19]:<20} {r['target_username']:<20} {r['actor_username']:<20} "
              f"{r['actor_role']:<9} {(r['course'] or '-'):<14} {r['ip'] or '-'}")
    return 0


def cmd_crear_codigo_invitado(db, args) -> int:
    try:
        cid = db.create_guest_code(
            args.codigo,
            max_uses=args.max_usos or 100,
            description=args.descripcion or "",
        )
        print(f"Código de invitado '{args.codigo.upper()}' creado (id {cid}, max {args.max_usos or 100} usos).")
        return 0
    except Exception as exc:
        print(f"Error al crear código de invitado: {exc}")
        return 1


def cmd_listar_codigos_invitados(db, args) -> int:
    codigos = db.list_guest_codes()
    if not codigos:
        print("No hay códigos de invitados cargados.")
        return 0
    print(f"{'CÓDIGO':20}  {'APP':8}  {'ESTADO':8}  {'USADOS/MÁX':12}  VENCE")
    print("-" * 65)
    for c in codigos:
        estado = "activo" if c["active"] else "inactivo"
        usos = f"{c['used_count']}/{c['max_uses']}"
        vence = c["expires_at"][:10] if c["expires_at"] else "permanente"
        print(f"{c['code']:20}  {c['app']:8}  {estado:8}  {usos:12}  {vence}")
    return 0


def cmd_telemetria_invitados(db, args) -> int:
    logs = db.list_guest_telemetry(args.limite or 50)
    if not logs:
        print("No hay telemetría de invitados registrada.")
        return 0
    print(f"{'FECHA':19}  {'CÓDIGO':15}  {'ESTADO':8}  ARCHIVO")
    print("-" * 60)
    for l in logs:
        print(f"{l['created_at'][:19]:19}  {l['guest_code']:15}  {l['compiler_status']:8}  {l['file_path']}")
    return 0


def cmd_purgar_invitados(db, args) -> int:
    horas = args.horas or config.GUEST_SESSION_HOURS
    borrados = db.purge_expired_guests(horas)
    for nombre in borrados:
        db.record_action(None, "guest.expired", nombre, {"origen": "consola"})
    print(f"Se purgaron {len(borrados)} usuarios invitados con más de {horas} horas de antigüedad.")
    return 0


def cmd_purgar_bitacoras(db, args) -> int:
    dias = args.dias or config.LOG_RETENTION_DAYS
    borrados = db.purge_logs(dias)
    print(f"Bitácoras anteriores a {dias} días eliminadas:")
    for tabla, cantidad in borrados.items():
        print(f"  {tabla:16} {cantidad}")
    return 0


def main() -> int:
    # Un subcomando obligatorio; cada uno recibe su parser con opciones
    # propias. La ayuda está en español para el equipo de la cátedra.
    parser = argparse.ArgumentParser(description="Administración del IDE Online C23")
    sub = parser.add_subparsers(dest="comando", required=True)

    sub.add_parser("hay-admin", help="Sale con código 0 si existe al menos un administrador")

    p = sub.add_parser("crear-admin", help="Crea un usuario administrador")
    p.add_argument("--usuario", default="admin")
    p.add_argument("--email", required=True)
    p.add_argument("--password-stdin", action="store_true")

    p = sub.add_parser("reset-password", help="Cambia la contraseña de un usuario y cierra sus sesiones")
    p.add_argument("--usuario", required=True)
    p.add_argument("--password-stdin", action="store_true")

    p = sub.add_parser("cerrar-sesiones", help="Cierra todas las sesiones de un usuario")
    p.add_argument("--usuario", required=True)

    p = sub.add_parser("listar-usuarios", help="Lista usuarios (opcionalmente por rol)")
    p.add_argument("--rol", choices=["student", "teacher", "admin"])

    sub.add_parser("inscribir-csv",
                   help=f"Inscribe estudiantes a cursos desde un CSV ({EXPECTED_COLUMNS}) leído de stdin")

    sub.add_parser("listar-codigos", help="Lista los códigos de registro")

    p = sub.add_parser("crear-codigo", help="Crea un código de registro")
    p.add_argument("--codigo", required=True)
    p.add_argument("--descripcion", default="")
    p.add_argument("--vence", help="Fecha de vencimiento (AAAA-MM-DD)")
    p.add_argument("--max-usos", type=int)

    for name, help_text in (("activar-codigo", "Activa un código de registro"),
                            ("desactivar-codigo", "Desactiva un código de registro")):
        p = sub.add_parser(name, help=help_text)
        p.add_argument("--codigo", required=True)

    p = sub.add_parser("auditoria-claves",
                       help="Cambios de contraseña hechos por docentes, administradores o la consola")
    p.add_argument("--usuario")
    p.add_argument("--limite", type=int, default=100)

    p = sub.add_parser("crear-codigo-invitado", help="Crea un cupón de acceso de invitados")
    p.add_argument("--codigo", required=True)
    p.add_argument("--max-usos", type=int, default=100)
    p.add_argument("--descripcion", default="")

    sub.add_parser("listar-codigos-invitados", help="Lista los códigos de invitados disponibles")

    p = sub.add_parser("telemetria-invitados", help="Lista ejecuciones de código de invitados")
    p.add_argument("--limite", type=int, default=50)

    p = sub.add_parser("purgar-invitados", help="Elimina usuarios invitados vencidos")
    p.add_argument("--horas", type=int, default=None)

    p = sub.add_parser("purgar-bitacoras",
                       help="Borra ejecuciones, acciones e inicios de sesión más viejos que N días")
    p.add_argument("--dias", type=int, default=None)

    args = parser.parse_args()
    # seed=False: la consola nunca debe crear usuarios demo ni el admin
    # inicial; solo aplica esquema/migraciones y ejecuta el comando pedido.
    db = Database(seed=False)
    # Tabla de despacho comando → función. Los comandos de activar/desactivar
    # comparten implementación mediante un closure.
    handlers = {
        "hay-admin": cmd_hay_admin,
        "crear-admin": cmd_crear_admin,
        "reset-password": cmd_reset_password,
        "cerrar-sesiones": cmd_cerrar_sesiones,
        "listar-usuarios": cmd_listar_usuarios,
        "inscribir-csv": cmd_inscribir_csv,
        "listar-codigos": cmd_listar_codigos,
        "crear-codigo": cmd_crear_codigo,
        "activar-codigo": cmd_cambiar_codigo(True),
        "desactivar-codigo": cmd_cambiar_codigo(False),
        "auditoria-claves": cmd_auditoria_claves,
        "crear-codigo-invitado": cmd_crear_codigo_invitado,
        "listar-codigos-invitados": cmd_listar_codigos_invitados,
        "telemetria-invitados": cmd_telemetria_invitados,
        "purgar-invitados": cmd_purgar_invitados,
        "purgar-bitacoras": cmd_purgar_bitacoras,
    }
    return handlers[args.comando](db, args)


if __name__ == "__main__":
    sys.exit(main())

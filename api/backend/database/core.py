"""
Conexión a PostgreSQL y verificación del esquema.

El esquema NO se crea desde Python: lo crean y actualizan las migraciones de
dbmate (api/db/migrations/), que se aplican antes de arrancar la API. Acá solo
se verifica que la base esté al día y se crean los usuarios iniciales.
"""

import threading
from contextlib import contextmanager

from backend import config

# Tabla donde dbmate registra las migraciones aplicadas (ver api/db/dbmate.sh).
MIGRATIONS_TABLE = "dbmate_migrations"

# Usuarios de demostración: solo se crean con SEED_DEMO_USERS=true.
DEMO_USERS = [
    ("admin", "admin@test.com", "admin123", "admin"),
    ("docente1", "docente1@test.com", "docente123", "teacher"),
    ("alumno1", "alumno1@test.com", "password123", "student"),
    ("alumno2", "alumno2@test.com", "password123", "student"),
]


class DatabaseBusy(Exception):
    """Pool de conexiones agotado: el sistema está sobrecargado."""


class DatabaseCore:
    """Conexiones, transacciones y creación del esquema."""

    def __init__(self, db_url: str = None, seed: bool = True):
        self.db_url = db_url or config.DATABASE_URL
        # Se exige PostgreSQL: el código usa ON CONFLICT, RETURNING, FOR UPDATE,
        # advisory locks y tipos propios que no existen en otros motores.
        if not self.db_url.startswith(("postgresql://", "postgres://")):
            raise RuntimeError(
                "Falta DATABASE_URL de PostgreSQL "
                "(postgresql://usuario:clave@host:5432/base)."
            )
        self._pool = None
        self._pool_lock = threading.Lock()
        self._slots = None
        # Valida la conexión, crea el esquema y (opcionalmente) siembra datos
        # antes de que el servidor acepte la primera petición.
        self._init_db(seed)

    # ----------------------------------------------------------------
    # Conexiones
    # ----------------------------------------------------------------
    def _get_pool(self):
        # Pool perezoso con doble verificación: el primer acceso crea el
        # ThreadedConnectionPool; el lock evita crear dos pools si dos hilos
        # llegan a la vez.
        if self._pool is None:
            with self._pool_lock:
                if self._pool is None:
                    from psycopg2.pool import ThreadedConnectionPool
                    # Cada conexión, en la zona de la plataforma: las fechas
                    # (timestamptz) llegan y se interpretan en esa zona.
                    self._pool = ThreadedConnectionPool(
                        1, config.DB_POOL_MAX, self.db_url,
                        options=f"-c timezone={config.TIMEZONE}")
        return self._pool

    def _pool_slots(self) -> threading.BoundedSemaphore:
        # ThreadedConnectionPool falla en el acto si está agotado: el
        # semáforo hace esperar (hasta DB_POOL_TIMEOUT_SECONDS) a que se
        # libere una conexión.
        if self._slots is None:
            with self._pool_lock:
                if self._slots is None:
                    self._slots = threading.BoundedSemaphore(config.DB_POOL_MAX)
        return self._slots

    def pool_in_use(self) -> int:
        # Permisos tomados del semáforo = conexiones en uso.
        return config.DB_POOL_MAX - self._pool_slots()._value

    @contextmanager
    def connection(self):
        """Abre una conexión transaccional.

        Hace commit al salir sin errores, rollback si hay una excepción y
        siempre devuelve la conexión al pool. Si no hay conexiones libres
        durante DB_POOL_TIMEOUT_SECONDS lanza ``DatabaseBusy`` (503).
        """
        slots = self._pool_slots()
        if not slots.acquire(timeout=config.DB_POOL_TIMEOUT_SECONDS):
            from backend.apps.ide import capacity
            capacity.record_overload("db_pool")
            raise DatabaseBusy("No hay conexiones libres a la base de datos.")
        try:
            pool = self._get_pool()
            conn = pool.getconn()
        except Exception:
            slots.release()
            raise
        broken = False
        try:
            yield conn
            # Commit implícito del bloque: cada método público del mixin es
            # una transacción completa.
            conn.commit()
        except Exception:
            # Si el rollback también falla, la conexión está irrecuperable:
            # se marca broken para devolverla con close=True y no reutilizarla.
            try:
                conn.rollback()
            except Exception:
                broken = True
            raise
        finally:
            # putconn(close=True) descarta la conexión; el pool creará otra.
            pool.putconn(conn, close=broken or bool(conn.closed))
            slots.release()

    # ----------------------------------------------------------------
    # Esquema
    # ----------------------------------------------------------------
    def _init_db(self, seed: bool = True):
        self.check_migrations()
        # Los usuarios iniciales son datos, no esquema: necesitan el hash de
        # contraseñas de Python, por eso no van en una migración SQL.
        if seed:
            self._seed_users()

    def pending_migrations(self) -> list:
        """Migraciones de api/db/migrations que la base todavía no tiene."""
        expected = sorted(
            f.name.split("_", 1)[0]
            for f in config.MIGRATIONS_DIR.glob("*.sql")
            if f.name.split("_", 1)[0].isdigit()
        )
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT to_regclass(%s)", (f"public.{MIGRATIONS_TABLE}",))
            if cur.fetchone()[0] is None:
                return expected
            cur.execute(f"SELECT version FROM {MIGRATIONS_TABLE}")
            applied = {row[0] for row in cur.fetchall()}
        return [version for version in expected if version not in applied]

    def check_migrations(self) -> None:
        """Falla si la base no tiene todas las migraciones aplicadas.

        Arrancar con un esquema viejo daría errores raros en cualquier
        consulta; es mejor no arrancar y decir qué falta.
        """
        pending = self.pending_migrations()
        if pending:
            raise RuntimeError(
                "La base de datos no está al día: faltan las migraciones "
                f"{', '.join(pending)}. Aplicalas con api/db/dbmate.sh up "
                "(o ./gestionar.sh migrar con Docker)."
            )

    # ----------------------------------------------------------------
    # Usuarios iniciales
    # ----------------------------------------------------------------
    def _seed_users(self):
        # Usuarios de demostración: solo con SEED_DEMO_USERS=true. Si la cuenta
        # ya existe no se pisa la contraseña (podría haber sido cambiada).
        if config.SEED_DEMO_USERS:
            print("[DB] ⚠ SEED_DEMO_USERS activo: se crean usuarios de demostración. "
                  "No usar en producción.")
            for uname, email, pwd, role in DEMO_USERS:
                if not self.get_user_by_username(uname):
                    # Con el IDE habilitado, para probar sin canjear códigos.
                    self.create_user(uname, email, pwd, role=role, apps=["ide"])
        else:
            # Sin seed, igual conviene avisar si quedaron cuentas demo con su
            # contraseña original de una instalación anterior.
            self._warn_demo_users()

        # Si no hay ningún administrador, se intenta crear el inicial desde
        # variables de entorno. Si no hay contraseña, solo se avisa: el admin
        # se crea luego con ./gestionar.sh crear-admin.
        if self.count_users_with_role("admin") == 0:
            self._create_initial_admin()

    def _create_initial_admin(self):
        password = config.INITIAL_ADMIN_PASSWORD
        if not password:
            print("[DB] ⚠ No hay ningún administrador. Crealo con './gestionar.sh crear-admin' "
                  "(o definí INITIAL_ADMIN_PASSWORD).")
            return

        username = config.INITIAL_ADMIN_USERNAME or "admin"
        email = config.INITIAL_ADMIN_EMAIL or "admin@localhost"
        # Si el nombre/email ya pertenece a un estudiante o docente, no se
        # promueve silenciosamente: se pide elegir otro nombre.
        if self.user_identity_in_use(username, email):
            print(f"[DB] ⚠ No hay administradores y '{username}' ya existe con otro rol. "
                  "Definí INITIAL_ADMIN_USERNAME con un nombre libre.")
            return

        self.create_user(username, email, password, role="admin")
        print(f"[DB] Administrador inicial creado: {username}")

    def _warn_demo_users(self):
        """Avisa si quedan cuentas de demostración con su contraseña por defecto."""
        # Se verifica el hash real (no se asume): si el usuario ya cambió la
        # contraseña, no hay nada que advertir.
        from backend.security import verify_password
        for uname, _email, pwd, _role in DEMO_USERS:
            user = self.get_user_by_username(uname)
            if user and verify_password(pwd, user["password_hash"], user["salt"]):
                print(f"[DB] ⚠ La cuenta de demostración '{uname}' conserva su contraseña "
                      "por defecto. Cambiala o eliminala antes de pasar a producción.")

-- migrate:up
-- =====================================================================
--  Versión 0.1 del esquema (punto de partida de las migraciones).
--
--  Es IDEMPOTENTE a propósito: en una base nueva crea todo y en una base
--  creada por versiones anteriores del IDE (cuando el esquema lo armaba
--  api/backend/database/core.py al arrancar) solo completa lo que falta, sin
--  tocar los datos. Así las instalaciones existentes adoptan dbmate sin pasos
--  manuales. Las migraciones siguientes NO necesitan ser idempotentes:
--  dbmate garantiza que cada una corre una sola vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Usuarios y credenciales. username/email son únicos; el hash y el salt
-- nunca se exponen al frontend.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(64) UNIQUE NOT NULL,
    email VARCHAR(128) UNIQUE NOT NULL,
    password_hash VARCHAR(256) NOT NULL,
    salt VARCHAR(64) NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'student',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
-- Bases anteriores a los roles.
ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(16) NOT NULL DEFAULT 'student';

-- ---------------------------------------------------------------------
-- Espacio de trabajo de cada usuario. Una fila con is_folder=TRUE es una
-- carpeta; el path es la clave lógica dentro del usuario.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS files (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    path VARCHAR(512) NOT NULL,
    content TEXT DEFAULT '',
    is_folder BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, path)
);

-- ---------------------------------------------------------------------
-- Cursos y asignaciones. Un estudiante está en un solo curso (índice único
-- más abajo); un docente puede estar en varios.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS courses (
    id SERIAL PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    short_name VARCHAR(32) UNIQUE NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS course_students (
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(course_id, user_id)
);

-- Bases anteriores a la regla "un curso por estudiante": se conservan las
-- inscripciones más antiguas (menor ctid) y se agrega el índice único.
DELETE FROM course_students a
USING course_students b
WHERE a.user_id = b.user_id AND a.ctid > b.ctid;
CREATE UNIQUE INDEX IF NOT EXISTS idx_course_students_user ON course_students(user_id);

CREATE TABLE IF NOT EXISTS course_teachers (
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(course_id, user_id)
);

-- ---------------------------------------------------------------------
-- Archivos que un estudiante comparte con los docentes de su curso. Se
-- guarda la ruta y se mantiene sincronizada en rename/delete.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS shared_files (
    id SERIAL PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    path VARCHAR(512) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(student_id, path)
);
CREATE INDEX IF NOT EXISTS idx_shared_files_course ON shared_files(course_id);

-- ---------------------------------------------------------------------
-- Inicios de sesión (exitosos y fallidos): bloqueo por fuerza bruta,
-- "último ingreso" y bitácora del panel.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS login_history (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    username VARCHAR(64) NOT NULL,
    ip VARCHAR(64) DEFAULT '',
    user_agent VARCHAR(512) DEFAULT '',
    success INTEGER NOT NULL DEFAULT 1,
    login_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_login_history_user ON login_history(user_id, login_at);
CREATE INDEX IF NOT EXISTS idx_login_history_username ON login_history(username, login_at);
CREATE INDEX IF NOT EXISTS idx_login_history_ip ON login_history(ip, login_at);
CREATE INDEX IF NOT EXISTS idx_login_history_login_at ON login_history(login_at);

-- ---------------------------------------------------------------------
-- Códigos de registro (por ejemplo, uno por cursada).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration_codes (
    id SERIAL PRIMARY KEY,
    code VARCHAR(64) UNIQUE NOT NULL,
    description VARCHAR(256) NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMP NULL,
    max_uses INTEGER NULL,
    uses INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
-- Código con el que se registró cada usuario (NULL: alta por un
-- administrador o anterior a los códigos).
ALTER TABLE users ADD COLUMN IF NOT EXISTS registration_code_id INTEGER
    REFERENCES registration_codes(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------
-- Cupones de invitados y dispositivo que usó cada uno (1 uso por
-- dispositivo y cupón).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS guest_codes (
    id SERIAL PRIMARY KEY,
    code VARCHAR(64) UNIQUE NOT NULL,
    description VARCHAR(256) NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMP NULL,
    max_uses INTEGER NOT NULL DEFAULT 100,
    used_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS guest_device_claims (
    id SERIAL PRIMARY KEY,
    guest_code_id INTEGER NOT NULL REFERENCES guest_codes(id) ON DELETE CASCADE,
    device_id VARCHAR(128) NOT NULL,
    -- SET NULL (no CASCADE): al borrar al invitado el registro del
    -- dispositivo queda, y el cupón no puede reutilizarse en ese equipo.
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(guest_code_id, device_id)
);
-- Bases creadas con user_id NOT NULL ... ON DELETE CASCADE.
ALTER TABLE guest_device_claims ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE guest_device_claims DROP CONSTRAINT IF EXISTS guest_device_claims_user_id_fkey;
ALTER TABLE guest_device_claims ADD CONSTRAINT guest_device_claims_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------
-- Contraseñas cambiadas por otra persona (docente, admin o consola).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS password_reset_audit (
    id SERIAL PRIMARY KEY,
    target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    target_username VARCHAR(64) NOT NULL,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_username VARCHAR(64) NOT NULL,
    actor_role VARCHAR(16) NOT NULL,
    course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
    ip VARCHAR(64) DEFAULT '',
    user_agent VARCHAR(512) DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_password_reset_target ON password_reset_audit(target_user_id, created_at);

-- ---------------------------------------------------------------------
-- Bitácora de ejecuciones de todos los usuarios (invitados incluidos).
-- username y role se copian porque los invitados se borran al salir.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS execution_logs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    username VARCHAR(64) NOT NULL,
    role VARCHAR(16) NOT NULL,
    guest_code_id INTEGER REFERENCES guest_codes(id) ON DELETE SET NULL,
    guest_code VARCHAR(64),
    device_id VARCHAR(128),
    file_path VARCHAR(512) NOT NULL,
    source_code TEXT NOT NULL DEFAULT '',
    -- compiling | ok | error | timeout | failed | aborted
    compiler_status VARCHAR(16) NOT NULL DEFAULT 'compiling',
    compiler_output TEXT,
    error_count INTEGER NOT NULL DEFAULT 0,
    warning_count INTEGER NOT NULL DEFAULT 0,
    -- finished | stopped_by_user | timeout | output_limit | disconnected ...
    end_reason VARCHAR(32),
    exit_code INTEGER,
    duration_ms INTEGER,
    ip VARCHAR(64) DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    finished_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_exec_logs_created ON execution_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_exec_logs_user ON execution_logs(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_exec_logs_role ON execution_logs(role, created_at);
CREATE INDEX IF NOT EXISTS idx_exec_logs_device ON execution_logs(device_id);

-- ---------------------------------------------------------------------
-- Bitácora de acciones: quién hizo qué, sobre qué y desde dónde.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS action_logs (
    id SERIAL PRIMARY KEY,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_username VARCHAR(64) NOT NULL,
    actor_role VARCHAR(16) NOT NULL,
    action VARCHAR(48) NOT NULL,
    target VARCHAR(256) NOT NULL DEFAULT '',
    details JSONB,
    ip VARCHAR(64) DEFAULT '',
    user_agent VARCHAR(512) DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_action_logs_created ON action_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_action_logs_actor ON action_logs(actor_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_action_logs_action ON action_logs(action, created_at);

-- ---------------------------------------------------------------------
-- Datos iniciales y adopción de bases anteriores.
--
-- Hasta ahora las migraciones de datos se marcaban en la tabla
-- schema_migrations(name) del código Python. Se consulta para no repetir
-- lo que ya se aplicó y después se elimina: desde acá el registro lo lleva
-- dbmate (tabla dbmate_migrations).
-- ---------------------------------------------------------------------
DO $$
DECLARE
    legacy BOOLEAN := to_regclass('public.schema_migrations') IS NOT NULL;
    already_copied BOOLEAN := FALSE;
BEGIN
    -- Las tablas viejas pueden no existir: todo lo que las nombra va con
    -- EXECUTE, que se analiza solo si realmente se ejecuta.

    -- Código de registro inicial: solo en instalaciones nuevas. En una base
    -- existente ya se creó (y si el admin lo borró, no debe reaparecer).
    IF NOT legacy THEN
        INSERT INTO registration_codes (code, description)
        VALUES ('cursadA_2027*', 'Cursada 2027')
        ON CONFLICT (code) DO NOTHING;
    END IF;

    -- Ejecuciones de invitados de la tabla anterior (guest_execution_logs)
    -- a la bitácora unificada, si todavía no se copiaron. La tabla vieja se
    -- conserva sin uso; se elimina en una versión posterior.
    IF legacy THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE name = $1)'
            INTO already_copied USING 'guest_logs_to_execution_logs';
    END IF;
    IF to_regclass('public.guest_execution_logs') IS NOT NULL AND NOT already_copied THEN
        EXECUTE $sql$
            INSERT INTO execution_logs
                (user_id, username, role, guest_code_id, guest_code, device_id,
                 file_path, source_code, compiler_status, compiler_output, created_at)
            SELECT g.user_id, COALESCE(u.username, '(invitado)'), 'guest',
                   g.guest_code_id, c.code, g.device_id, g.file_path, g.source_code,
                   g.compiler_status, g.compiler_output, g.created_at
            FROM guest_execution_logs g
            LEFT JOIN users u ON u.id = g.user_id
            LEFT JOIN guest_codes c ON c.id = g.guest_code_id
            ORDER BY g.id
        $sql$;
    END IF;

    IF legacy THEN
        EXECUTE 'DROP TABLE schema_migrations';
    END IF;
END $$;

-- migrate:down
-- La versión inicial no se revierte: bajarla borraría todos los datos. Para
-- volver atrás se restaura un respaldo (./gestionar.sh restaurar-db).
DO $$
BEGIN
    RAISE EXCEPTION 'La migración inicial (v0.1) no se puede revertir. Restaurá un respaldo con ./gestionar.sh restaurar-db.';
END $$;

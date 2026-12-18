-- migrate:up

-- ---------------------------------------------------------------------
-- Administradores de una app (por ahora, Pampero SQL): entran a su panel
-- de administración sin ser administradores de asado. Los otorga la
-- administración de asado.
-- ---------------------------------------------------------------------
CREATE TABLE app_admins (
    app VARCHAR(32) NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(64),
    PRIMARY KEY (app, user_id)
);

-- ---------------------------------------------------------------------
-- Actividad en las apps con backend propio, registrada por el gateway de
-- asado: en Pampero SQL, cada consulta y cada verificación de ejercicio.
-- Del resultado se guarda la cantidad de filas, nunca las filas. Se purga
-- con la misma retención que las demás bitácoras (LOG_RETENTION_DAYS).
-- ---------------------------------------------------------------------
CREATE TABLE app_activity_logs (
    id SERIAL PRIMARY KEY,
    app VARCHAR(32) NOT NULL,
    action VARCHAR(16) NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    username VARCHAR(64) NOT NULL,
    role VARCHAR(16) NOT NULL,
    guest_code VARCHAR(64),
    device_id VARCHAR(128),
    ip VARCHAR(64) NOT NULL DEFAULT '',
    input TEXT NOT NULL DEFAULT '',
    guide VARCHAR(64),
    exercise VARCHAR(64),
    status_code INTEGER NOT NULL,
    success BOOLEAN NOT NULL,
    correct BOOLEAN,
    row_count INTEGER,
    duration_ms INTEGER,
    error TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_app_activity_app_created ON app_activity_logs (app, created_at);
CREATE INDEX idx_app_activity_user ON app_activity_logs (app, user_id, created_at);

-- migrate:down

DROP TABLE app_activity_logs;
DROP TABLE app_admins;

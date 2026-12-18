-- migrate:up

-- ---------------------------------------------------------------------
-- Plataforma asado multiapp: qué apps tiene habilitadas cada usuario.
-- Las apps se definen en el código (backend/platform/apps.py); acá solo se
-- guarda la habilitación. Los invitados no tienen filas: entran solo al IDE.
-- ---------------------------------------------------------------------
CREATE TABLE user_apps (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    app VARCHAR(32) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, app)
);

-- Las cuentas existentes quedan con las apps por defecto (IDE y Soporte).
INSERT INTO user_apps (user_id, app)
SELECT u.id, a.app
FROM users u CROSS JOIN (VALUES ('ide'), ('soporte')) AS a(app)
WHERE u.role <> 'guest';

-- ---------------------------------------------------------------------
-- Ajustes de la plataforma que se cambian desde el panel (clave → JSON).
-- ---------------------------------------------------------------------
CREATE TABLE platform_settings (
    key VARCHAR(64) PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by VARCHAR(64)
);

-- Como hasta ahora: registrarse exige un código de registro vigente.
INSERT INTO platform_settings (key, value) VALUES ('registration_requires_code', 'true');

-- migrate:down

DROP TABLE platform_settings;
DROP TABLE user_apps;

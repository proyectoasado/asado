-- migrate:up

-- ---------------------------------------------------------------------
-- Códigos de acceso por aplicación. Además del código general de registro
-- (que protege la creación de cuentas), cada app puede exigir su propio
-- código: por ejemplo, uno por materia, para que solo quienes la cursan
-- habiliten esa app en su cuenta. Una app puede tener varios códigos, con
-- vencimiento o permanentes y con un límite de usos opcional. No se borran:
-- se desactivan (quedan referenciados por las cuentas que los usaron).
-- ---------------------------------------------------------------------
CREATE TABLE app_access_codes (
    id SERIAL PRIMARY KEY,
    app VARCHAR(32) NOT NULL,
    code VARCHAR(64) UNIQUE NOT NULL,
    description VARCHAR(256) NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMP NULL,
    max_uses INTEGER NULL,
    uses INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(64)
);
CREATE INDEX app_access_codes_app_idx ON app_access_codes (app);

-- Con qué código se habilitó cada app (NULL: por defecto o a mano).
ALTER TABLE user_apps ADD COLUMN access_code_id INTEGER
    REFERENCES app_access_codes(id) ON DELETE SET NULL;

-- Apps que exigen código de acceso (ninguna: como hasta ahora, el IDE se
-- habilita solo al crear la cuenta).
INSERT INTO platform_settings (key, value) VALUES ('apps_requiring_code', '[]');

-- ---------------------------------------------------------------------
-- Los códigos de invitado pasan a ser de la plataforma: cada uno es de una
-- app (los existentes, del IDE Online C23).
-- ---------------------------------------------------------------------
ALTER TABLE guest_codes ADD COLUMN app VARCHAR(32) NOT NULL DEFAULT 'ide';

-- migrate:down

ALTER TABLE guest_codes DROP COLUMN app;
DELETE FROM platform_settings WHERE key = 'apps_requiring_code';
ALTER TABLE user_apps DROP COLUMN access_code_id;
DROP TABLE app_access_codes;

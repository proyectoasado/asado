-- migrate:up

-- ---------------------------------------------------------------------
-- Cupo de los invitados en las apps con backend propio (gateway de apps,
-- docs/GATEWAY_APPS.md). Como en el IDE, se cuenta por
-- código de invitado y dispositivo: volver a entrar no reinicia el cupo. El
-- IDE sigue contando sus ejecuciones en execution_logs.
-- ---------------------------------------------------------------------
CREATE TABLE app_guest_usage (
    app VARCHAR(32) NOT NULL,
    guest_code VARCHAR(64) NOT NULL,
    device_id VARCHAR(128) NOT NULL,
    uses INTEGER NOT NULL DEFAULT 0 CHECK (uses >= 0),
    updated_at TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP,
    PRIMARY KEY (app, guest_code, device_id)
);

-- migrate:down

DROP TABLE app_guest_usage;

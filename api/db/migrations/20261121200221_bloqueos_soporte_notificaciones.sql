-- migrate:up

-- ---------------------------------------------------------------------
-- Bloqueos de acceso: por usuario, por IP o por dispositivo de invitado.
-- Un bloqueo está activo mientras no se levante (revoked_at) ni venza
-- (expires_at; NULL = indefinido). Se conserva el historial.
-- ---------------------------------------------------------------------
CREATE TABLE access_blocks (
    id SERIAL PRIMARY KEY,
    kind VARCHAR(16) NOT NULL CHECK (kind IN ('user', 'ip', 'device')),
    -- user: id del usuario; ip: dirección; device: device_id del invitado.
    value VARCHAR(128) NOT NULL,
    -- Nombre legible para listados (username del bloqueado, si aplica).
    label VARCHAR(128) NOT NULL DEFAULT '',
    reason VARCHAR(500) NOT NULL DEFAULT '',
    expires_at TIMESTAMP,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_by_username VARCHAR(64) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMP,
    revoked_by_username VARCHAR(64)
);
CREATE INDEX idx_access_blocks_lookup ON access_blocks(kind, value) WHERE revoked_at IS NULL;
CREATE INDEX idx_access_blocks_created ON access_blocks(created_at);

-- ---------------------------------------------------------------------
-- Tickets del formulario público de soporte y sus respuestas.
-- ---------------------------------------------------------------------
CREATE TABLE support_tickets (
    id SERIAL PRIMARY KEY,
    category VARCHAR(16) NOT NULL CHECK (category IN ('bloqueo', 'cuenta', 'consulta', 'otro')),
    name VARCHAR(128) NOT NULL,
    email VARCHAR(254) NOT NULL,
    subject VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'abierto' CHECK (status IN ('abierto', 'resuelto')),
    -- Usuario o email que la persona dice tener (sirve cuando no puede
    -- ingresar, por ejemplo si está bloqueada).
    account_hint VARCHAR(128),
    -- Contexto de quien lo cargó (si tenía sesión, su usuario).
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    username VARCHAR(64),
    ip VARCHAR(64) NOT NULL DEFAULT '',
    user_agent VARCHAR(512) NOT NULL DEFAULT '',
    device_id VARCHAR(128),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP,
    resolved_by_username VARCHAR(64)
);
CREATE INDEX idx_support_tickets_status ON support_tickets(status, created_at);
CREATE INDEX idx_support_tickets_ip ON support_tickets(ip, created_at);

CREATE TABLE support_replies (
    id SERIAL PRIMARY KEY,
    ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    admin_username VARCHAR(64) NOT NULL,
    message TEXT NOT NULL,
    -- 'sent': enviada por mail; 'failed': el envío falló; 'manual': el
    -- administrador la mandó desde su propio correo (mail no configurado).
    delivery VARCHAR(16) NOT NULL CHECK (delivery IN ('sent', 'failed', 'manual')),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_support_replies_ticket ON support_replies(ticket_id, created_at);

-- ---------------------------------------------------------------------
-- Enlaces por mail de un solo uso: verificar el email y restablecer la
-- contraseña. Se guarda el hash (SHA-256) del token, nunca el token.
-- ---------------------------------------------------------------------
CREATE TABLE email_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose VARCHAR(16) NOT NULL CHECK (purpose IN ('verify', 'reset')),
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_email_tokens_user ON email_tokens(user_id, purpose, created_at);

-- Las cuentas existentes se consideran verificadas; solo los registros
-- hechos con el envío de mails activo arrancan sin verificar.
ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT TRUE;

-- migrate:down

ALTER TABLE users DROP COLUMN email_verified;
DROP TABLE email_tokens;
DROP TABLE support_replies;
DROP TABLE support_tickets;
DROP TABLE access_blocks;

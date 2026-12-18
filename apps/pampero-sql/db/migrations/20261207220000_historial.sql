-- migrate:up

-- Historial de consultas de cada cuenta de asado (D15). user_id es el id de
-- la cuenta en asado: esta base no tiene acceso a la de la plataforma.
CREATE TABLE query_history (
    id BIGSERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    sql TEXT NOT NULL,
    platform VARCHAR(16) NOT NULL,
    database VARCHAR(64) NOT NULL,
    success BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_query_history_user ON query_history (user_id, created_at DESC);

-- migrate:down

DROP TABLE query_history;

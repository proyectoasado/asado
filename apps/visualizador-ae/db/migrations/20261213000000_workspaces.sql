-- migrate:up

-- Archivos / sesiones guardadas del Visualizador Algoritmos y Estructuras.
-- user_id corresponde a la cuenta en asado (incluidos usuarios invitados
-- efímeros mientras dura su sesión): esta base está aislada de la plataforma.
CREATE TABLE workspaces (
    id BIGSERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    name VARCHAR(120) NOT NULL,
    structure_type VARCHAR(32) NOT NULL,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    state JSONB NOT NULL DEFAULT '{}'::jsonb,
    history JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_workspaces_user ON workspaces (user_id, updated_at DESC, id DESC);

-- migrate:down

DROP TABLE workspaces;

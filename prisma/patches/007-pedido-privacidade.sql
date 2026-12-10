DO $$
BEGIN
  CREATE TYPE pedido_privacidade_tipo AS ENUM ('exportacao', 'exclusao');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE pedido_privacidade_estado AS ENUM ('recebido', 'processando', 'pronto', 'concluido', 'falhou');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS pedido_privacidade (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  protocolo     VARCHAR(32) NOT NULL,
  usuario_id    INTEGER NOT NULL REFERENCES usuario (id) ON DELETE RESTRICT,
  tipo          pedido_privacidade_tipo NOT NULL,
  estado        pedido_privacidade_estado NOT NULL,
  prazo_em      TIMESTAMPTZ NOT NULL,
  resultado     TEXT NOT NULL,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  concluido_em  TIMESTAMPTZ,
  CONSTRAINT pedido_privacidade_protocolo_unique UNIQUE (protocolo)
);

CREATE INDEX IF NOT EXISTS pedido_privacidade_usuario_tipo_criado_idx ON pedido_privacidade (usuario_id, tipo, criado_em DESC);

COMMENT ON TABLE pedido_privacidade IS 'Pedido de cópia ou de anonimização da própria conta. Sem senha, token ou arquivo.';

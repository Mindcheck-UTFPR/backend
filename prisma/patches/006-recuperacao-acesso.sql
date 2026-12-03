-- Token de uso único para redefinição de senha. O valor em claro não é gravado.
CREATE TABLE IF NOT EXISTS recuperacao_acesso (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email_normalizado  VARCHAR(255) NOT NULL,
  token_hash         VARCHAR(64) NOT NULL,
  usuario_id         INTEGER REFERENCES usuario (id) ON DELETE CASCADE,
  expira_em          TIMESTAMPTZ NOT NULL,
  usado_em           TIMESTAMPTZ,
  criado_em          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT recuperacao_acesso_token_hash_unique UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS recuperacao_acesso_email_criado_idx
  ON recuperacao_acesso (email_normalizado, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_avaliacao_usuario_criado_em
  ON avaliacao (usuario_id, criado_em DESC);

-- Mindcheck MVP — PostgreSQL 16
-- Rode no banco `mindcheck` e depois: pnpm prisma:pull && pnpm prisma:generate

CREATE TYPE humor_nivel AS ENUM (
  'muito_baixo',
  'baixo',
  'neutro',
  'bom',
  'muito_bom'
);

CREATE TYPE pergunta_tipo AS ENUM (
  'escala',
  'polar',
  'escolha_unica',
  'aberta'
);

CREATE TYPE papel_usuario AS ENUM (
  'usuario',
  'admin'
);

CREATE TABLE usuario (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome               VARCHAR(120) NOT NULL,
  email              VARCHAR(255) NOT NULL,
  senha_hash         VARCHAR(255) NOT NULL,
  papel              papel_usuario NOT NULL DEFAULT 'usuario',
  termos_aceitos_em  TIMESTAMPTZ NOT NULL,
  termos_versao      VARCHAR(20) NOT NULL,
  criado_em          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT usuario_email_unique UNIQUE (email)
);

CREATE TABLE sessao (
  id                   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id           INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  refresh_token_hash   VARCHAR(64) NOT NULL,
  expira_em            TIMESTAMPTZ NOT NULL,
  criado_em            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sessao_refresh_token_hash_unique UNIQUE (refresh_token_hash)
);

CREATE INDEX sessao_usuario_id_idx ON sessao (usuario_id);

CREATE TABLE checkin_diario (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id        INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  data              DATE NOT NULL,
  humor             humor_nivel NOT NULL,
  intensidade       SMALLINT,
  sono_horas        NUMERIC(3, 1),
  estudou           BOOLEAN,
  atividade_fisica  BOOLEAN,
  relacoes          SMALLINT,
  eventos           VARCHAR(280),
  criado_em         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  editado_em        TIMESTAMPTZ,
  CONSTRAINT checkin_diario_usuario_data_unique UNIQUE (usuario_id, data),
  CONSTRAINT checkin_diario_intensidade_chk CHECK (intensidade IS NULL OR intensidade BETWEEN 1 AND 5),
  CONSTRAINT checkin_diario_sono_horas_chk CHECK (sono_horas IS NULL OR (sono_horas >= 0 AND sono_horas <= 24)),
  CONSTRAINT checkin_diario_relacoes_chk CHECK (relacoes IS NULL OR relacoes BETWEEN 1 AND 5)
);

CREATE TABLE questionario (
  id        INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome      VARCHAR(80) NOT NULL,
  descricao TEXT,
  ordem     SMALLINT NOT NULL,
  ativo     BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT questionario_nome_unique UNIQUE (nome)
);

CREATE TABLE questionario_versao (
  id                         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  questionario_id            INTEGER NOT NULL REFERENCES questionario (id) ON DELETE CASCADE,
  versao                     VARCHAR(20) NOT NULL,
  ativa                      BOOLEAN NOT NULL DEFAULT FALSE,
  periodo_reaplicacao_dias   SMALLINT NOT NULL,
  criado_em                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  publicada_em               TIMESTAMPTZ,
  CONSTRAINT questionario_versao_questionario_versao_unique UNIQUE (questionario_id, versao),
  CONSTRAINT questionario_versao_periodo_chk CHECK (periodo_reaplicacao_dias > 0)
);

CREATE UNIQUE INDEX questionario_versao_uma_ativa_idx
  ON questionario_versao (questionario_id)
  WHERE ativa IS TRUE;

CREATE TABLE pergunta (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  versao_id    INTEGER NOT NULL REFERENCES questionario_versao (id) ON DELETE CASCADE,
  texto        TEXT NOT NULL,
  tipo         pergunta_tipo NOT NULL,
  ordem        SMALLINT NOT NULL,
  obrigatoria  BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT pergunta_versao_ordem_unique UNIQUE (versao_id, ordem)
);

CREATE TABLE opcao_pergunta (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pergunta_id     INTEGER NOT NULL REFERENCES pergunta (id) ON DELETE CASCADE,
  texto           VARCHAR(200) NOT NULL,
  valor_numerico  SMALLINT NOT NULL,
  ordem           SMALLINT NOT NULL,
  CONSTRAINT opcao_pergunta_pergunta_ordem_unique UNIQUE (pergunta_id, ordem)
);

CREATE TABLE faixa_interpretacao (
  id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  versao_id           INTEGER NOT NULL REFERENCES questionario_versao (id) ON DELETE CASCADE,
  minimo              SMALLINT NOT NULL,
  maximo              SMALLINT NOT NULL,
  codigo              VARCHAR(40) NOT NULL,
  rotulo              VARCHAR(80) NOT NULL,
  texto_orientativo   TEXT NOT NULL,
  CONSTRAINT faixa_interpretacao_intervalo_chk CHECK (maximo >= minimo),
  CONSTRAINT faixa_interpretacao_versao_codigo_unique UNIQUE (versao_id, codigo)
);

CREATE TABLE avaliacao (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id   INTEGER NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  versao_id    INTEGER NOT NULL REFERENCES questionario_versao (id) ON DELETE RESTRICT,
  revisao      INTEGER NOT NULL DEFAULT 1,
  concluida_em TIMESTAMPTZ,
  criado_em    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX avaliacao_usuario_id_idx ON avaliacao (usuario_id);
CREATE INDEX avaliacao_versao_id_idx ON avaliacao (versao_id);
CREATE UNIQUE INDEX avaliacao_rascunho_usuario_versao_idx
  ON avaliacao (usuario_id, versao_id)
  WHERE concluida_em IS NULL;

CREATE TABLE resposta (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  avaliacao_id  INTEGER NOT NULL REFERENCES avaliacao (id) ON DELETE CASCADE,
  pergunta_id   INTEGER NOT NULL REFERENCES pergunta (id) ON DELETE RESTRICT,
  opcao_id      INTEGER REFERENCES opcao_pergunta (id) ON DELETE RESTRICT,
  texto         TEXT,
  CONSTRAINT resposta_avaliacao_pergunta_unique UNIQUE (avaliacao_id, pergunta_id),
  CONSTRAINT resposta_conteudo_chk CHECK (
    (opcao_id IS NOT NULL AND texto IS NULL)
    OR (opcao_id IS NULL AND texto IS NOT NULL)
  )
);

CREATE TABLE resultado (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  avaliacao_id   INTEGER NOT NULL REFERENCES avaliacao (id) ON DELETE CASCADE,
  pontuacao      SMALLINT NOT NULL,
  faixa_id       INTEGER NOT NULL REFERENCES faixa_interpretacao (id) ON DELETE RESTRICT,
  calculado_em   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT resultado_avaliacao_unique UNIQUE (avaliacao_id)
);

CREATE TABLE publicacao_questionario (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id   INTEGER NOT NULL REFERENCES usuario (id) ON DELETE RESTRICT,
  versao_id    INTEGER NOT NULL REFERENCES questionario_versao (id) ON DELETE RESTRICT,
  operacao     VARCHAR(20) NOT NULL,
  ocorrido_em  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE usuario IS 'Conta do universitário e aceite de termos.';
COMMENT ON TABLE sessao IS 'Refresh token. Logout apaga a linha.';
COMMENT ON TABLE checkin_diario IS 'Hábito diário. Um registro por usuário por dia. Não usa pergunta/resposta.';
COMMENT ON TABLE questionario IS 'Catálogo (ex.: PHQ-9). Não é o envio do aluno.';
COMMENT ON TABLE questionario_versao IS 'Versão do questionário, não do aplicativo.';
COMMENT ON TABLE pergunta IS 'Pergunta aberta não possui opcao_pergunta.';
COMMENT ON TABLE opcao_pergunta IS 'Peso da pontuação automática em valor_numerico.';
COMMENT ON TABLE faixa_interpretacao IS 'Critério da versão. Não é criado no envio do aluno.';
COMMENT ON TABLE avaliacao IS 'Um envio do aluno. concluida_em nula é rascunho. Não é diagnóstico.';
COMMENT ON TABLE resposta IS 'opcao_id para pergunta fechada; texto para aberta.';
COMMENT ON TABLE resultado IS 'Score automático (soma + faixa). Não é diagnóstico.';
COMMENT ON TABLE publicacao_questionario IS 'Quem publicou a versão e quando. Sem enunciado, resposta ou humor.';

-- Estrutura aditiva: versões existentes continuam com apenas a pontuação geral.
CREATE TABLE IF NOT EXISTS dimensao (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  versao_id INTEGER NOT NULL REFERENCES questionario_versao(id) ON DELETE CASCADE,
  codigo VARCHAR(40) NOT NULL,
  nome VARCHAR(120) NOT NULL,
  ordem SMALLINT NOT NULL CHECK (ordem > 0),
  UNIQUE (versao_id, codigo), UNIQUE (versao_id, ordem), UNIQUE (id, versao_id)
);
ALTER TABLE pergunta ADD COLUMN IF NOT EXISTS dimensao_id INTEGER;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pergunta_dimensao_versao_fk' AND conrelid = 'pergunta'::regclass) THEN
    ALTER TABLE pergunta ADD CONSTRAINT pergunta_dimensao_versao_fk
      FOREIGN KEY (dimensao_id, versao_id) REFERENCES dimensao(id, versao_id);
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS faixa_dimensao (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  dimensao_id INTEGER NOT NULL REFERENCES dimensao(id) ON DELETE CASCADE,
  minimo SMALLINT NOT NULL,
  maximo SMALLINT NOT NULL CHECK (maximo >= minimo),
  codigo VARCHAR(40) NOT NULL,
  rotulo VARCHAR(80) NOT NULL,
  texto_orientativo TEXT NOT NULL,
  UNIQUE (dimensao_id, codigo), UNIQUE (id, dimensao_id)
);
CREATE TABLE IF NOT EXISTS resultado_dimensao (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  resultado_id INTEGER NOT NULL REFERENCES resultado(id) ON DELETE CASCADE,
  dimensao_id INTEGER NOT NULL REFERENCES dimensao(id),
  faixa_id INTEGER NOT NULL,
  pontuacao SMALLINT NOT NULL,
  UNIQUE (resultado_id, dimensao_id),
  FOREIGN KEY (faixa_id, dimensao_id) REFERENCES faixa_dimensao(id, dimensao_id)
);
CREATE INDEX IF NOT EXISTS pergunta_dimensao_idx ON pergunta(dimensao_id);

CREATE TABLE recuperacao_acesso (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email_normalizado  VARCHAR(255) NOT NULL,
  token_hash         VARCHAR(64) NOT NULL,
  usuario_id         INTEGER REFERENCES usuario (id) ON DELETE CASCADE,
  expira_em          TIMESTAMPTZ NOT NULL,
  usado_em           TIMESTAMPTZ,
  criado_em          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT recuperacao_acesso_token_hash_unique UNIQUE (token_hash)
);

CREATE INDEX recuperacao_acesso_email_criado_idx ON recuperacao_acesso (email_normalizado, criado_em DESC);

COMMENT ON TABLE recuperacao_acesso IS 'Token de uso único para redefinir a senha. Sem o token em claro e sem senha.';
CREATE TYPE pedido_privacidade_tipo AS ENUM ('exportacao', 'exclusao');
CREATE TYPE pedido_privacidade_estado AS ENUM ('recebido', 'processando', 'pronto', 'concluido', 'falhou');

CREATE TABLE pedido_privacidade (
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

CREATE INDEX pedido_privacidade_usuario_tipo_criado_idx ON pedido_privacidade (usuario_id, tipo, criado_em DESC);

COMMENT ON TABLE pedido_privacidade IS 'Pedido de cópia ou de anonimização da própria conta. Sem senha, token ou arquivo.';
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS foto BYTEA;
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS foto_atualizada_em TIMESTAMPTZ;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'usuario_foto_tamanho_chk' AND conrelid = 'usuario'::regclass) THEN
    ALTER TABLE usuario ADD CONSTRAINT usuario_foto_tamanho_chk CHECK (foto IS NULL OR octet_length(foto) <= 262144);
  END IF;
END $$;

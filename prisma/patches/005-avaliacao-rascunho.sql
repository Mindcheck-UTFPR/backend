ALTER TABLE avaliacao ADD COLUMN IF NOT EXISTS revisao INTEGER NOT NULL DEFAULT 1;
ALTER TABLE avaliacao ADD COLUMN IF NOT EXISTS concluida_em TIMESTAMPTZ;

-- Avaliações anteriores com resultado já eram concluídas, não rascunhos.
UPDATE avaliacao AS a
SET concluida_em = r.calculado_em
FROM resultado AS r
WHERE r.avaliacao_id = a.id AND a.concluida_em IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS avaliacao_rascunho_usuario_versao_idx
  ON avaliacao (usuario_id, versao_id)
  WHERE concluida_em IS NULL;

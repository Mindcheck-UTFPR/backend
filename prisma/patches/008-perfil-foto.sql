ALTER TABLE usuario ADD COLUMN IF NOT EXISTS foto BYTEA;
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS foto_atualizada_em TIMESTAMPTZ;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'usuario_foto_tamanho_chk' AND conrelid = 'usuario'::regclass) THEN
    ALTER TABLE usuario ADD CONSTRAINT usuario_foto_tamanho_chk CHECK (foto IS NULL OR octet_length(foto) <= 262144);
  END IF;
END $$;

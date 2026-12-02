import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

describe.runIf(process.env.RUN_DB_TESTS === '1')('migração de avaliações anteriores', () => {
  it('classifica resultados antigos como concluídos antes do índice de rascunhos', async () => {
    const url = new URL(process.env.DATABASE_URL || '')
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/mindcheck_test') throw new Error('Use somente mindcheck_test local')
    const { prisma } = await import('./config/prisma.js')
    const sql = await readFile(new URL('../prisma/patches/005-avaliacao-rascunho.sql', import.meta.url), 'utf8')
    await prisma.$transaction(async tx => {
      // Tabelas temporárias isolam a simulação sem alterar dados das demais suítes.
      await tx.$executeRawUnsafe('CREATE TEMP TABLE avaliacao (id INTEGER PRIMARY KEY, usuario_id INTEGER, versao_id INTEGER) ON COMMIT DROP')
      await tx.$executeRawUnsafe('CREATE TEMP TABLE resultado (avaliacao_id INTEGER, calculado_em TIMESTAMPTZ) ON COMMIT DROP')
      await tx.$executeRawUnsafe('INSERT INTO avaliacao VALUES (1,1,1),(2,1,1)')
      await tx.$executeRawUnsafe("INSERT INTO resultado VALUES (1,'2026-01-01T12:00:00Z'),(2,'2026-01-02T12:00:00Z')")
      for (const statement of sql.split(';').filter(item => item.trim())) await tx.$executeRawUnsafe(statement)
      const rows = await tx.$queryRaw<{ id: number; concluida_em: Date | null }[]>`SELECT id, concluida_em FROM avaliacao ORDER BY id`
      expect(rows).toHaveLength(2)
      expect(rows.every(item => item.concluida_em instanceof Date)).toBe(true)
    })
    await prisma.$disconnect()
  })
})

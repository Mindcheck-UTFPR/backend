import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { describe, expect, it } from 'vitest'

describe.runIf(process.env.RUN_DB_TESTS === '1')('MIND-29/30 — relatório de uma avaliação no PostgreSQL', () => {
  it('baixa o PDF próprio concluído e trata indisponibilidade e ausência de sessão', async () => {
    const banco = new URL(process.env.DATABASE_URL || '')
    if (!['localhost', '127.0.0.1'].includes(banco.hostname) || banco.pathname !== '/mindcheck_test') {
      throw new Error('Banco local mindcheck_test obrigatório.')
    }
    const { app } = await import('./app.js')
    const { prisma } = await import('./config/prisma.js')
    const { emitirAccessToken } = await import('./utils/tokens.js')
    let usuarioId: number | undefined
    let questionarioId: number | undefined
    try {
      const usuario = await prisma.usuario.create({
        data: {
          nome: 'Participante sintético',
          email: randomUUID() + '@example.test',
          senha_hash: 'fixture',
          termos_aceitos_em: new Date(),
          termos_versao: '1.0',
        },
      })
      usuarioId = usuario.id
      const sessao = await prisma.sessao.create({
        data: { usuario_id: usuario.id, refresh_token_hash: randomUUID(), expira_em: new Date(Date.now() + 3_600_000) },
      })
      const token = await emitirAccessToken(usuario, sessao.id)
      const questionario = await prisma.questionario.create({
        data: { nome: 'Avaliação sintética ' + randomUUID(), ordem: 1 },
      })
      questionarioId = questionario.id
      const versao = await prisma.questionario_versao.create({
        data: {
          questionario_id: questionario.id,
          versao: '1.0',
          publicada_em: new Date(),
          periodo_reaplicacao_dias: 1,
          faixa_interpretacao: {
            create: { minimo: 7, maximo: 7, codigo: 'faixa-teste', rotulo: 'Atenção', texto_orientativo: 'Orientação sintética em português.' },
          },
        },
        include: { faixa_interpretacao: true },
      })
      const rascunho = await prisma.avaliacao.create({ data: { usuario_id: usuario.id, versao_id: versao.id } })
      const concluida = await prisma.avaliacao.create({
        data: {
          usuario_id: usuario.id,
          versao_id: versao.id,
          concluida_em: new Date('2026-12-01T12:00:00.000Z'),
          resultado: { create: { pontuacao: 7, faixa_id: versao.faixa_interpretacao[0].id } },
        },
      })

      const caminho = (id: number) => `/avaliacoes/${id}/relatorio.pdf`
      const pdf = await request(app).get(caminho(concluida.id)).auth(token, { type: 'bearer' })
        .parse((response, callback) => {
          const partes: Buffer[] = []
          response.on('data', (parte: Buffer) => partes.push(parte))
          response.once('error', callback)
          response.once('end', () => callback(null, Buffer.concat(partes)))
        })
        .expect(200)
        .expect('Content-Type', /application\/pdf/)
        .expect('Content-Disposition', 'attachment; filename="mindcheck-relatorio.pdf"')
        .expect('Cache-Control', 'no-store')
      expect(Buffer.isBuffer(pdf.body)).toBe(true)
      expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-')
      expect(Number(pdf.header['content-length'])).toBe(pdf.body.length)
      expect(pdf.body.subarray(-6).toString()).toBe('%%EOF\n')
      await request(app).get(caminho(rascunho.id)).auth(token, { type: 'bearer' }).expect(404)
      await request(app).get(caminho(concluida.id)).expect(401)
    } finally {
      if (usuarioId !== undefined) await prisma.usuario.delete({ where: { id: usuarioId } })
      if (questionarioId !== undefined) await prisma.questionario.delete({ where: { id: questionarioId } })
      await prisma.$disconnect()
    }
  })
})

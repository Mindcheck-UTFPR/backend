import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { describe, expect, it } from 'vitest'

describe.runIf(process.env.RUN_DB_TESTS === '1')('MIND-138 — leitura própria de resultados', () => {
  it('pagina conclusões com empate, ignora resultados ausentes e preserva versão/faixa originais', async () => {
    const url = new URL(process.env.DATABASE_URL || '')
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/mindcheck_test') throw new Error('Banco local mindcheck_test obrigatório.')
    const { app } = await import('./app.js')
    const { prisma } = await import('./config/prisma.js')
    const { emitirAccessToken } = await import('./utils/tokens.js')
    const usuarios: number[] = []
    let questionarioId: number | undefined
    async function conta() {
      const u = await prisma.usuario.create({ data: { nome: 'Leitura sintética', email: randomUUID() + '@example.test', senha_hash: 'teste', termos_aceitos_em: new Date(), termos_versao: '1.0' } })
      usuarios.push(u.id)
      const sessao = await prisma.sessao.create({ data: { usuario_id: u.id, refresh_token_hash: randomUUID(), expira_em: new Date(Date.now() + 3600000) } })
      return { id: u.id, token: await emitirAccessToken(u, sessao.id) }
    }
    try {
      const u = await conta(), outra = await conta()
      const q = await prisma.questionario.create({ data: { nome: 'Histórico ' + randomUUID(), ordem: 1 } })
      questionarioId = q.id
      async function versao(numero: string, pontos: number) {
        return prisma.questionario_versao.create({ data: { questionario_id: q.id, versao: numero, ativa: numero === '2', publicada_em: new Date(), periodo_reaplicacao_dias: 1,
          faixa_interpretacao: { create: { minimo: pontos, maximo: pontos, codigo: 'faixa-' + numero, rotulo: 'Versão ' + numero, texto_orientativo: 'Somente teste; não é diagnóstico.' } },
        }, include: { faixa_interpretacao: true } })
      }
      const v1 = await versao('1', 1), v2 = await versao('2', 9)
      const instante = new Date('2026-12-01T12:00:00.000Z')
      async function conclusao(usuarioId: number, v: typeof v1, pontos: number) {
        return prisma.avaliacao.create({ data: { usuario_id: usuarioId, versao_id: v.id, concluida_em: instante, resultado: { create: { pontuacao: pontos, faixa_id: v.faixa_interpretacao[0].id } } } })
      }
      const antiga = await conclusao(u.id, v1, 1), atual = await conclusao(u.id, v2, 9)
      const privada = await conclusao(outra.id, v2, 9)
      await prisma.avaliacao.create({ data: { usuario_id: u.id, versao_id: v2.id, concluida_em: new Date('2026-12-02T12:00:00.000Z') } })
      await prisma.avaliacao.create({ data: { usuario_id: u.id, versao_id: v2.id } })
      const get = (path: string) => request(app).get(path).auth(u.token, { type: 'bearer' })
      const primeira = await get('/avaliacoes?limite=1&pagina=1').expect(200)
      expect(primeira.headers['cache-control']).toBe('no-store')
      expect(primeira.body.avaliacoes.map((a: { id: number }) => a.id)).toEqual([atual.id])
      expect(primeira.body.temProxima).toBe(true)
      const segunda = await get('/avaliacoes?limite=1&pagina=2').expect(200)
      expect(segunda.body.avaliacoes.map((a: { id: number }) => a.id)).toEqual([antiga.id])
      expect(segunda.body.temProxima).toBe(false)
      expect(segunda.body.avaliacoes[0]).toMatchObject({ versaoId: v1.id, versao: '1', resultado: { pontuacao: 1, faixa: { codigo: 'faixa-1' } } })
      const resumo = JSON.stringify(primeira.body)
      expect(resumo).not.toContain('respostas')
      expect(resumo).not.toContain('senha')
      expect(resumo).not.toContain('valor_numerico')
      const ultimo = await get('/questionarios/' + q.id + '/resultado').expect(200)
      expect(ultimo.body.resultado).toMatchObject({ id: atual.id, versaoId: v2.id, resultado: { pontuacao: 9 } })
      const original = await get('/avaliacoes/' + antiga.id).expect(200)
      expect(original.body.avaliacao).toMatchObject({ versaoId: v1.id, resultado: { pontuacao: 1, faixa: { codigo: 'faixa-1' } } })
      await get('/avaliacoes/' + privada.id).expect(404)
      const vazia = await get('/avaliacoes?questionarioId=2147483647').expect(200)
      expect(vazia.body).toEqual({ avaliacoes: [], temProxima: false })
      await get('/avaliacoes?limite=51').expect(400)
      await get('/avaliacoes?pagina=0').expect(400)
      await get('/avaliacoes?usuarioId=' + outra.id).expect(400)
      await request(app).get('/avaliacoes').expect(401)
    } finally {
      await prisma.usuario.deleteMany({ where: { id: { in: usuarios } } })
      if (questionarioId !== undefined) await prisma.questionario.delete({ where: { id: questionarioId } })
      await prisma.$disconnect()
    }
  })
})

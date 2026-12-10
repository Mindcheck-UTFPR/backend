import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { describe, expect, it } from 'vitest'

describe.runIf(process.env.RUN_DB_TESTS === '1')('MIND-137 — rascunho persistido em PostgreSQL', () => {
  it('serializa abertura, preserva respostas na troca de versão e conclui sem duplicar', async () => {
    const url = new URL(process.env.DATABASE_URL || '')
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/mindcheck_test') throw new Error('Banco local mindcheck_test obrigatório.')
    const { app } = await import('./app.js')
    const { prisma } = await import('./config/prisma.js')
    const { emitirAccessToken } = await import('./utils/tokens.js')
    const contas: number[] = []
    let questionarioId: number | undefined
    async function conta() {
      const u = await prisma.usuario.create({ data: { nome: 'Teste rascunho', email: randomUUID() + '@example.test', senha_hash: 'teste', termos_aceitos_em: new Date(), termos_versao: '1.0' } })
      contas.push(u.id)
      const sessao = await prisma.sessao.create({ data: { usuario_id: u.id, refresh_token_hash: randomUUID(), expira_em: new Date(Date.now() + 3600000) } })
      return { id: u.id, token: await emitirAccessToken(u, sessao.id) }
    }
    try {
      const u = await conta(), outra = await conta()
      const q = await prisma.questionario.create({ data: { nome: 'Rascunho ' + randomUUID(), ordem: 1, questionario_versao: { create: {
        versao: '1', ativa: true, publicada_em: new Date(), periodo_reaplicacao_dias: 1,
        pergunta: { create: { texto: 'Pergunta sintética', ordem: 1, tipo: 'escala', opcao_pergunta: { create: [{ texto: 'A', valor_numerico: 0, ordem: 1 }, { texto: 'B', valor_numerico: 1, ordem: 2 }] } } },
        faixa_interpretacao: { create: { minimo: 0, maximo: 1, codigo: 'teste', rotulo: 'Teste', texto_orientativo: 'Não é diagnóstico.' } },
      } } }, include: { questionario_versao: { include: { pergunta: { include: { opcao_pergunta: true } } } } } })
      questionarioId = q.id
      const rota = '/questionarios/' + q.id, v1 = q.questionario_versao[0], p = v1.pergunta[0]
      const aberturas = await Promise.all(Array.from({ length: 3 }, () => request(app).post(rota + '/rascunho').auth(u.token, { type: 'bearer' })))
      expect(aberturas.map(r => r.status).sort()).toEqual([200, 200, 201])
      const id = aberturas[0].body.avaliacao.id
      expect(new Set(aberturas.map(r => r.body.avaliacao.id)).size).toBe(1)
      const resposta = { perguntaId: p.id, opcaoId: p.opcao_pergunta[0].id }
      const salvar = () => request(app).put('/avaliacoes/' + id).auth(u.token, { type: 'bearer' }).send({ revisao: 1, respostas: [resposta] })
      const gravacoes = await Promise.all([salvar(), salvar()])
      expect(gravacoes.map(r => r.status).sort()).toEqual([200, 409])
      await prisma.questionario_versao.update({ where: { id: v1.id }, data: { ativa: false } })
      const v2 = await prisma.questionario_versao.create({ data: {
        questionario_id: q.id, versao: '2', ativa: true, publicada_em: new Date(), periodo_reaplicacao_dias: 1,
        pergunta: { create: { texto: 'Nova pergunta sintética', ordem: 1, tipo: 'escala', opcao_pergunta: { create: { texto: 'Nova opção', valor_numerico: 0, ordem: 1 } } } },
        faixa_interpretacao: { create: { minimo: 0, maximo: 0, codigo: 'teste', rotulo: 'Teste novo', texto_orientativo: 'Não é diagnóstico.' } },
      }, include: { pergunta: { include: { opcao_pergunta: true } } } })
      const reaberto = await request(app).post(rota + '/rascunho').auth(u.token, { type: 'bearer' }).expect(200)
      expect(reaberto.body.avaliacao).toMatchObject({ id, versaoId: v1.id, revisao: 2, respostas: [resposta] })
      await request(app).get('/avaliacoes/' + id).auth(outra.token, { type: 'bearer' }).expect(404)
      await request(app).put('/avaliacoes/' + id).auth(outra.token, { type: 'bearer' }).send({ revisao: 2, respostas: [resposta] }).expect(404)
      await request(app).post('/avaliacoes/' + id + '/concluir').auth(outra.token, { type: 'bearer' }).send({ revisao: 2 }).expect(404)
      const concluir = () => request(app).post('/avaliacoes/' + id + '/concluir').auth(u.token, { type: 'bearer' }).send({ revisao: 2 })
      const concluidas = await Promise.all([concluir(), concluir()])
      expect(concluidas.map(r => r.status)).toEqual([200, 200])
      expect(concluidas.map(r => r.body.avaliacao.resultado.pontuacao)).toEqual([0, 0])
      expect(await prisma.avaliacao.count({ where: { usuario_id: u.id, questionario_versao: { questionario_id: q.id } } })).toBe(1)
      expect(await prisma.resultado.count({ where: { avaliacao_id: id } })).toBe(1)
      await request(app).put('/avaliacoes/' + id).auth(u.token, { type: 'bearer' }).send({ revisao: 3, respostas: [resposta] }).expect(409)
      await request(app).post(rota + '/rascunho').auth(u.token, { type: 'bearer' }).expect(409)

      // Abertura versus envio direto precisam respeitar a mesma trava, não só a constraint por versão.
      const corrida = await Promise.all([
        request(app).post(rota + '/rascunho').auth(outra.token, { type: 'bearer' }),
        request(app).post(rota + '/avaliacoes').auth(outra.token, { type: 'bearer' }).send({ respostas: [{ perguntaId: v2.pergunta[0].id, opcaoId: v2.pergunta[0].opcao_pergunta[0].id }] }),
      ])
      expect(corrida.map(r => r.status).sort()).toEqual([201, 409])
    } finally {
      await prisma.usuario.deleteMany({ where: { id: { in: contas } } })
      if (questionarioId !== undefined) await prisma.questionario.delete({ where: { id: questionarioId } })
      await prisma.$disconnect()
    }
  })
})

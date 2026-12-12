import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { describe, expect, it } from 'vitest'

describe.runIf(process.env.RUN_DB_TESTS === '1')('MIND-63 — dimensões versionadas', () => {
  it('valida publicação, calcula/persiste dimensões e mantém faixas originais após nova versão', async () => {
    const url = new URL(process.env.DATABASE_URL || '')
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/mindcheck_test') throw new Error('Banco local mindcheck_test obrigatório.')
    const { prisma } = await import('./config/prisma.js')
    const { app } = await import('./app.js')
    const { emitirAccessToken } = await import('./utils/tokens.js')
    const contas: number[] = []
    let questionarioId: number | undefined
    async function conta(admin = false) {
      const u = await prisma.usuario.create({ data: { nome: 'Dimensões sintéticas', email: randomUUID() + '@example.test', senha_hash: 'teste', papel: admin ? 'admin' : 'usuario', termos_aceitos_em: new Date(), termos_versao: '1.0' } })
      contas.push(u.id)
      const s = await prisma.sessao.create({ data: { usuario_id: u.id, refresh_token_hash: randomUUID(), expira_em: new Date(Date.now() + 3600000) } })
      return { id: u.id, token: await emitirAccessToken(u, s.id) }
    }
    const faixa = (minimo: number, maximo: number, codigo = 'teste') => ({ minimo, maximo, codigo, rotulo: 'Teste ' + codigo, textoOrientativo: 'Exemplo sintético; não é diagnóstico.' })
    const entrada = {
      perguntas: [
        { texto: 'Pergunta A', tipo: 'escala', ordem: 1, dimensaoCodigo: 'a', opcoes: [{ texto: 'A0', valorNumerico: 0, ordem: 1 }, { texto: 'A2', valorNumerico: 2, ordem: 2 }] },
        { texto: 'Pergunta B', tipo: 'escala', ordem: 2, dimensaoCodigo: 'b', opcoes: [{ texto: 'B0', valorNumerico: 0, ordem: 1 }, { texto: 'B3', valorNumerico: 3, ordem: 2 }] },
      ],
      faixas: [faixa(0, 5)],
      dimensoes: [{ codigo: 'a', nome: 'Área sintética A', ordem: 1, faixas: [faixa(0, 1, 'a0'), faixa(2, 2, 'a2')] }, { codigo: 'b', nome: 'Área sintética B', ordem: 2, faixas: [faixa(0, 3, 'b')] }],
    }
    try {
      const admin = await conta(true), u = await conta(), outra = await conta()
      const criado = await request(app).post('/admin/questionarios').auth(admin.token, { type: 'bearer' }).send({ nome: 'Dimensões ' + randomUUID(), versao: '1', ordem: 1, periodoReaplicacaoDias: 1 }).expect(201)
      const q = criado.body.questionario
      questionarioId = q.id
      const v1 = q.versoes[0].id, rota = `/admin/questionarios/${q.id}/versoes/${v1}`
      await request(app).put(rota).auth(u.token, { type: 'bearer' }).send(entrada).expect(403)
      await request(app).put(rota).auth(admin.token, { type: 'bearer' }).send({ ...entrada, dimensoes: [{ ...entrada.dimensoes[0], faixas: [faixa(2, 1)] }] }).expect(400)
      const invalida = { ...entrada, dimensoes: [{ ...entrada.dimensoes[0], faixas: [faixa(2, 2)] }, entrada.dimensoes[1]] }
      await request(app).put(rota).auth(admin.token, { type: 'bearer' }).send(invalida).expect(200)
      const recusada = await request(app).post(rota + '/publicar').auth(admin.token, { type: 'bearer' }).expect(400)
      expect(recusada.body.erro.codigo).toBe('PUBLICACAO_INVALIDA')
      await request(app).put(rota).auth(admin.token, { type: 'bearer' }).send(entrada).expect(200)
      await request(app).post(rota + '/publicar').auth(admin.token, { type: 'bearer' }).expect(200)
      await request(app).put(rota).auth(admin.token, { type: 'bearer' }).send(entrada).expect(403)
      const estrutura = await request(app).get('/questionarios/' + q.id).auth(u.token, { type: 'bearer' }).expect(200)
      const respostas = estrutura.body.questionario.versao.perguntas.map((p: { id: number; opcoes: { id: number }[] }) => ({ perguntaId: p.id, opcaoId: p.opcoes[1].id }))
      const aberta = await request(app).post(`/questionarios/${q.id}/rascunho`).auth(u.token, { type: 'bearer' }).expect(201)
      const id = aberta.body.avaliacao.id
      await request(app).put('/avaliacoes/' + id).auth(u.token, { type: 'bearer' }).send({ revisao: 1, respostas }).expect(200)
      const final = await request(app).post('/avaliacoes/' + id + '/concluir').auth(u.token, { type: 'bearer' }).send({ revisao: 2 }).expect(200)
      expect(final.body.avaliacao.resultado).toMatchObject({ pontuacao: 5, dimensoes: [{ codigo: 'a', pontuacao: 2, faixa: { codigo: 'a2' } }, { codigo: 'b', pontuacao: 3, faixa: { codigo: 'b' } }] })
      const gravadas = await prisma.resultado_dimensao.findMany({ where: { resultado: { avaliacao_id: id } } })
      expect(gravadas).toHaveLength(2)
      const direta = await request(app).post(`/questionarios/${q.id}/avaliacoes`).auth(outra.token, { type: 'bearer' }).send({ respostas }).expect(201)
      expect(direta.body.avaliacao.resultado.dimensoes).toEqual(final.body.avaliacao.resultado.dimensoes)
      const nova = await request(app).post(`/admin/questionarios/${q.id}/versoes`).auth(admin.token, { type: 'bearer' }).send({ versao: '2' }).expect(201)
      const v2 = nova.body.questionario.versoes.find((v: { versao: string }) => v.versao === '2')
      expect(v2.dimensoes).toHaveLength(2)
      expect(v2.perguntas.map((p: { dimensaoCodigo: string }) => p.dimensaoCodigo)).toEqual(['a', 'b'])
      const diferentes = { ...entrada, perguntas: entrada.perguntas.map(p => ({ ...p, opcoes: p.opcoes.map(o => ({ ...o, valorNumerico: o.valorNumerico * 2 })) })), faixas: [faixa(0, 10)], dimensoes: entrada.dimensoes.map(d => ({ ...d, faixas: [faixa(0, 10, 'nova')] })) }
      const rotaV2 = `/admin/questionarios/${q.id}/versoes/${v2.id}`
      await request(app).put(rotaV2).auth(admin.token, { type: 'bearer' }).send(diferentes).expect(200)
      await request(app).post(rotaV2 + '/publicar').auth(admin.token, { type: 'bearer' }).expect(200)
      const historico = await request(app).get('/avaliacoes').auth(u.token, { type: 'bearer' }).expect(200)
      expect(historico.body.avaliacoes.find((a: { id: number }) => a.id === id).resultado).toEqual(final.body.avaliacao.resultado)
      const ultimo = await request(app).get(`/questionarios/${q.id}/resultado`).auth(u.token, { type: 'bearer' }).expect(200)
      expect(ultimo.body.resultado.resultado).toEqual(final.body.avaliacao.resultado)
      const detalhe = await request(app).get('/avaliacoes/' + id).auth(u.token, { type: 'bearer' }).expect(200)
      expect(detalhe.body.avaliacao.versaoId).toBe(v1)
      expect(detalhe.body.avaliacao.resultado).toMatchObject({
        ...final.body.avaliacao.resultado,
        escala: { minimo: 0, maximo: 5 },
        dimensoes: [
          { ...final.body.avaliacao.resultado.dimensoes[0], escala: { minimo: 0, maximo: 2 } },
          { ...final.body.avaliacao.resultado.dimensoes[1], escala: { minimo: 0, maximo: 3 } },
        ],
      })
      await request(app).get('/avaliacoes/' + id).auth(outra.token, { type: 'bearer' }).expect(404)
    } finally {
      if (questionarioId !== undefined) {
        await prisma.publicacao_questionario.deleteMany({ where: { questionario_versao: { questionario_id: questionarioId } } })
      }
      await prisma.usuario.deleteMany({ where: { id: { in: contas } } })
      if (questionarioId !== undefined) await prisma.questionario.delete({ where: { id: questionarioId } })
      await prisma.$disconnect()
    }
  })
})

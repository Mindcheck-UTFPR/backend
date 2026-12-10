import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { describe, expect, it } from 'vitest'

describe.runIf(process.env.RUN_DB_TESTS === '1')('MIND-36: retomada com PostgreSQL', () => {
  it('retoma respostas salvas, protege o rascunho e conclui uma única vez', async () => {
    const url = new URL(process.env.DATABASE_URL || '')
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/mindcheck_test') {
      throw new Error('Use o banco local mindcheck_test para este teste.')
    }
    const { app } = await import('./app.js')
    const { prisma } = await import('./config/prisma.js')
    const { emitirAccessToken } = await import('./utils/tokens.js')
    const usuarios: number[] = []
    let questionarioId: number | undefined
    async function conta() {
      const usuario = await prisma.usuario.create({ data: {
        nome: 'Conta de teste', email: randomUUID() + '@example.test', senha_hash: 'teste',
        termos_aceitos_em: new Date(), termos_versao: '1.0',
      } })
      usuarios.push(usuario.id)
      const sessao = await prisma.sessao.create({ data: {
        usuario_id: usuario.id, refresh_token_hash: randomUUID(), expira_em: new Date(Date.now() + 3600000),
      } })
      return { id: usuario.id, token: await emitirAccessToken(usuario, sessao.id) }
    }
    try {
      const titular = await conta()
      const outra = await conta()
      const q = await prisma.questionario.create({ data: { nome: 'Rascunho ' + randomUUID(), ordem: 1 } })
      questionarioId = q.id
      const versao = await prisma.questionario_versao.create({
        data: {
          questionario_id: q.id, versao: '1', ativa: true, publicada_em: new Date(), periodo_reaplicacao_dias: 1,
          pergunta: { create: {
            ordem: 1, tipo: 'escala', texto: 'Pergunta sintética',
            opcao_pergunta: { create: { ordem: 1, texto: 'Opção sintética', valor_numerico: 2 } },
          } },
          faixa_interpretacao: { create: {
            minimo: 2, maximo: 2, codigo: 'teste', rotulo: 'Teste', texto_orientativo: 'Não é diagnóstico.',
          } },
        },
        include: { pergunta: { include: { opcao_pergunta: true } }, faixa_interpretacao: true },
      })
      const pergunta = versao.pergunta[0]
      const resposta = { perguntaId: pergunta.id, opcaoId: pergunta.opcao_pergunta[0].id }
      const abrir = '/questionarios/' + q.id + '/rascunho'
      const bearer = { type: 'bearer' as const }
      const inicio = await request(app).post(abrir).auth(titular.token, bearer).expect(201)
      const { id, revisao } = inicio.body.avaliacao
      const rota = '/avaliacoes/' + id
      await request(app).post(rota + '/concluir').auth(titular.token, bearer).send({ revisao }).expect(400)
      const edicao = { revisao, respostas: [resposta] }
      await request(app).get(rota).expect(401)
      await request(app).get(rota).auth(outra.token, bearer).expect(404)
      await request(app).put(rota).auth(outra.token, bearer).send(edicao).expect(404)
      await request(app).post(rota + '/concluir').auth(outra.token, bearer).send({ revisao }).expect(404)

      const salva = await request(app).put(rota).auth(titular.token, bearer).send(edicao).expect(200)
      const conflito = await request(app).put(rota).auth(titular.token, bearer)
        .send({ revisao, respostas: [] }).expect(409)
      expect(conflito.body.erro.codigo).toBe('CONFLITO_AVALIACAO')
      const retomada = await request(app).post(abrir).auth(titular.token, bearer).expect(200)
      expect(retomada.body.avaliacao).toMatchObject({
        id, versaoId: versao.id, revisao: revisao + 1, respostas: [resposta], resultado: null,
      })
      const concluir = () => request(app).post(rota + '/concluir').auth(titular.token, bearer)
        .send({ revisao: salva.body.avaliacao.revisao }).expect(200)
      const primeira = await concluir()
      expect(primeira.body.avaliacao.resultado).toMatchObject({ pontuacao: 2, faixa: { codigo: 'teste' } })
      expect((await concluir()).body.avaliacao).toEqual(primeira.body.avaliacao)
      const resultados = await prisma.resultado.findMany({ where: { avaliacao_id: id } })
      expect(resultados).toHaveLength(1)
      expect(resultados[0]).toMatchObject({ pontuacao: 2, faixa_id: versao.faixa_interpretacao[0].id })
    } finally {
      await prisma.usuario.deleteMany({ where: { id: { in: usuarios } } })
      if (questionarioId !== undefined) await prisma.questionario.delete({ where: { id: questionarioId } })
      await prisma.$disconnect()
    }
  })
})

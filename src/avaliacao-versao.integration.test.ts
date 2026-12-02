import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { describe, expect, it } from 'vitest'

describe.runIf(process.env.RUN_DB_TESTS === '1')('MIND-25 com PostgreSQL', () => {
  it('grava a versão, as respostas, a soma e a faixa originais após a troca de versão ativa', async () => {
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
    function versao(id: number, numero: string, valor: number) {
      return prisma.questionario_versao.create({ data: {
        questionario_id: id, versao: numero, ativa: true, publicada_em: new Date(), periodo_reaplicacao_dias: 1,
        pergunta: { create: { ordem: 1, tipo: 'escala', texto: 'Pergunta sintética', opcao_pergunta: {
          create: { ordem: 1, texto: 'Opção sintética', valor_numerico: valor },
        } } },
        faixa_interpretacao: { create: { minimo: valor, maximo: valor, codigo: 'teste', rotulo: 'Teste', texto_orientativo: 'Não é diagnóstico.' } },
      }, include: { faixa_interpretacao: true } })
    }
    try {
      const titular = await conta()
      const outra = await conta()
      const q = await prisma.questionario.create({ data: { nome: 'Teste ' + randomUUID(), ordem: 1 } })
      questionarioId = q.id
      const v1 = await versao(q.id, '1', 2)
      const rota = '/questionarios/' + q.id
      const abertura = await request(app).get(rota).auth(titular.token, { type: 'bearer' }).expect(200)
      const formulario = abertura.body.questionario
      expect(formulario.versao.id).toBe(v1.id)
      expect(typeof formulario.comprovanteVersao).toBe('string')
      const pergunta = formulario.versao.perguntas[0]
      const resposta = { perguntaId: pergunta.id, opcaoId: pergunta.opcoes[0].id }
      const envio = { comprovanteVersao: formulario.comprovanteVersao, respostas: [resposta] }

      await prisma.questionario_versao.update({ where: { id: v1.id }, data: { ativa: false } })
      const v2 = await versao(q.id, '2', 7)
      const atual = await request(app).get(rota).auth(titular.token, { type: 'bearer' }).expect(200)
      expect(atual.body.questionario.versao.id).toBe(v2.id)

      await request(app).post(rota + '/avaliacoes').auth(outra.token, { type: 'bearer' }).send(envio).expect(400)
      const envios = await Promise.all(Array.from({ length: 3 }, () => request(app).post(rota + '/avaliacoes').auth(titular.token, { type: 'bearer' }).send(envio)))
      expect(envios.map(item => item.status).sort()).toEqual([201, 409, 409])
      expect(await prisma.avaliacao.count({ where: { usuario_id: titular.id, versao_id: v1.id } })).toBe(1)
      const final = envios.find(item => item.status === 201)!
      const id = final.body.avaliacao.id
      const gravada = await prisma.avaliacao.findUniqueOrThrow({ where: { id }, include: { resposta: true, resultado: true } })
      expect(gravada).toMatchObject({
        usuario_id: titular.id, versao_id: v1.id, concluida_em: expect.any(Date),
        resposta: [{ pergunta_id: resposta.perguntaId, opcao_id: resposta.opcaoId }],
        resultado: { pontuacao: 2, faixa_id: v1.faixa_interpretacao[0].id },
      })
      await request(app).get('/avaliacoes/' + id).auth(outra.token, { type: 'bearer' }).expect(404)
    } finally {
      await prisma.usuario.deleteMany({ where: { id: { in: usuarios } } })
      if (questionarioId !== undefined) await prisma.questionario.delete({ where: { id: questionarioId } })
      await prisma.$disconnect()
    }
  })
})

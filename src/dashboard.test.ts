import { Prisma } from '@prisma/client'
import express, { type NextFunction, type Request, type Response } from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RequisicaoAutenticada } from './middlewares/autenticacaoMiddleware.js'
import { ErroAplicacao } from './middlewares/errosMiddleware.js'

const mockPrisma = vi.hoisted(() => ({
  checkin_diario: {
    findMany: vi.fn(),
  },
  avaliacao: {
    findMany: vi.fn(),
  },
}))

vi.mock('./config/prisma.js', () => ({
  prisma: mockPrisma,
}))

vi.mock('./middlewares/autenticacaoMiddleware.js', () => ({
  autenticacaoMiddleware: (req: RequisicaoAutenticada, res: Response, next: NextFunction) => {
    const auth = req.headers.authorization
    if (!auth || !auth.startsWith('Bearer ')) {
      res.status(401).json({
        erro: { codigo: 'SESSAO_INVALIDA', mensagem: 'Entre para continuar.' },
      })
      return
    }
    const id = Number(auth.replace('Bearer usuario-', ''))
    req.usuario = {
	  id: Number.isFinite(id) && id > 0 ? id : 10,
	  nome: 'Usuário Teste',
	  email: 'teste@mindcheck.local',
	  papel: 'usuario',
	}
    next()
  },
}))

import oRotas from './routes/rotas.js'

const app = express()
app.use(express.json())
app.use(oRotas)
app.use((erro: unknown, _req: Request, res: Response, _next: NextFunction) => {
  void _next
  if (erro instanceof ErroAplicacao) {
    res.status(erro.status).json({
      erro: { codigo: erro.codigo, mensagem: erro.message },
    })
    return
  }
  res.status(500).json({
    erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' },
  })
})

describe('Dashboard — Resumo Semanal e Mensal (MIND-64)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPrisma.checkin_diario.findMany.mockResolvedValue([])
    mockPrisma.avaliacao.findMany.mockResolvedValue([])
  })

  it('retorna 401 SESSAO_INVALIDA quando não há token de autenticação', async () => {
    const resposta = await request(app).get('/dashboard/resumo')

    expect(resposta.status).toBe(401)
    expect(resposta.body.erro.codigo).toBe('SESSAO_INVALIDA')
    expect(resposta.headers['cache-control']).toBe('no-store')
  })

  it('rejeita filtros inválidos ou futuros com 400 ENTRADA_INVALIDA', async () => {
    const combinado = await request(app)
      .get('/dashboard/resumo?mes=2026-10&dataInicio=2026-10-01&dataFim=2026-10-07')
      .set('Authorization', 'Bearer usuario-10')
    expect(combinado.status).toBe(400)
    expect(combinado.body.erro.codigo).toBe('ENTRADA_INVALIDA')

    const futuro = await request(app)
      .get('/dashboard/resumo?mes=2099-01')
      .set('Authorization', 'Bearer usuario-10')
    expect(futuro.status).toBe(400)
    expect(futuro.body.erro.codigo).toBe('ENTRADA_INVALIDA')

    const janelaMaior365 = await request(app)
      .get('/dashboard/resumo?dataInicio=2025-01-01&dataFim=2026-01-02')
      .set('Authorization', 'Bearer usuario-10')
    expect(janelaMaior365.status).toBe(400)
    expect(janelaMaior365.body.erro.codigo).toBe('ENTRADA_INVALIDA')
  })

  it('retorna 200 OK com estrutura vazia quando o usuário não possui registros no período', async () => {
    const resposta = await request(app)
      .get('/dashboard/resumo?dataInicio=2026-10-01&dataFim=2026-10-07')
      .set('Authorization', 'Bearer usuario-42')

    expect(resposta.status).toBe(200)
    expect(mockPrisma.checkin_diario.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ usuario_id: 42 }),
      }),
    )
    expect(resposta.body).toEqual({
      periodo: {
        mes: null,
        dataInicio: '2026-10-01',
        dataFim: '2026-10-07',
        diasTotais: 7,
      },
      resumo: {
        diasRegistrados: 0,
        humorPredominante: null,
        mediaIntensidade: null,
        mediaSonoHoras: null,
      },
      serieHumor: [],
      serieSono: [],
      fatores: {
        sonoHoras: { media: null, registros: 0 },
        estudou: { diasSim: 0, diasNao: 0, totalDiasPeriodo: 7 },
        atividadeFisica: { diasSim: 0, diasNao: 0, totalDiasPeriodo: 7 },
        relacoes: { media: null, registros: 0 },
      },
      evolucaoQuestionarios: [],
      primeiroRegistro: null,
    })
  })

  it('preenche primeiroRegistro quando há exatamente 1 check-in no período', async () => {
    mockPrisma.checkin_diario.findMany.mockResolvedValue([
      {
        id: 1,
        usuario_id: 10,
        data: new Date('2026-10-03T00:00:00.000Z'),
        humor: 'bom',
        intensidade: null,
        sono_horas: new Prisma.Decimal('5.5'),
        estudou: true,
        atividade_fisica: false,
        relacoes: null,
        eventos: 'Texto privado não exposto',
        criado_em: new Date('2026-10-03T12:00:00.000Z'),
        editado_em: null,
      },
    ])

    const resposta = await request(app)
      .get('/dashboard/resumo?dataInicio=2026-10-01&dataFim=2026-10-07')
      .set('Authorization', 'Bearer usuario-10')

    expect(resposta.status).toBe(200)
    expect(resposta.body.resumo.diasRegistrados).toBe(1)
    expect(resposta.body.resumo.mediaIntensidade).toBeNull()
    expect(resposta.body.primeiroRegistro).toEqual({
      data: '2026-10-03',
      humor: 'bom',
      sonoHoras: 5.5,
      estudou: true,
      atividadeFisica: false,
    })
  })

  it('agrega séries semanais de humor, sono, fatores e marcos de questionários', async () => {
    mockPrisma.checkin_diario.findMany.mockResolvedValue([
      {
        id: 1,
        usuario_id: 10,
        data: new Date('2026-10-01T00:00:00.000Z'),
        humor: 'bom',
        intensidade: 4,
        sono_horas: new Prisma.Decimal('5.5'),
        estudou: true,
        atividade_fisica: false,
        relacoes: 4,
        eventos: null,
        criado_em: new Date('2026-10-01T12:00:00.000Z'),
        editado_em: null,
      },
      {
        id: 2,
        usuario_id: 10,
        data: new Date('2026-10-02T00:00:00.000Z'),
        humor: 'muito_bom',
        intensidade: 5,
        sono_horas: new Prisma.Decimal('7.5'),
        estudou: true,
        atividade_fisica: true,
        relacoes: 5,
        eventos: null,
        criado_em: new Date('2026-10-02T12:00:00.000Z'),
        editado_em: null,
      },
      {
        id: 3,
        usuario_id: 10,
        data: new Date('2026-10-03T00:00:00.000Z'),
        humor: 'bom',
        intensidade: null,
        sono_horas: new Prisma.Decimal('6.5'),
        estudou: false,
        atividade_fisica: true,
        relacoes: null,
        eventos: null,
        criado_em: new Date('2026-10-03T12:00:00.000Z'),
        editado_em: null,
      },
    ])

    mockPrisma.avaliacao.findMany.mockResolvedValue([
      {
        id: 11,
        usuario_id: 10,
        versao_id: 1,
        revisao: 1,
        concluida_em: new Date('2026-10-01T15:00:00.000Z'),
        criado_em: new Date('2026-10-01T14:50:00.000Z'),
        resultado: {
          id: 1,
          avaliacao_id: 11,
          pontuacao: 12,
          faixa_id: 3,
          calculado_em: new Date('2026-10-01T15:00:00.000Z'),
          faixa_interpretacao: { codigo: 'moderado', rotulo: 'Moderado' },
        },
        questionario_versao: {
          versao: '1.0.0',
          questionario: { id: 4, nome: 'PHQ-9', ordem: 1 },
        },
      },
      {
        id: 12,
        usuario_id: 10,
        versao_id: 1,
        revisao: 1,
        concluida_em: new Date('2026-10-07T15:00:00.000Z'),
        criado_em: new Date('2026-10-07T14:50:00.000Z'),
        resultado: {
          id: 2,
          avaliacao_id: 12,
          pontuacao: 6,
          faixa_id: 2,
          calculado_em: new Date('2026-10-07T15:00:00.000Z'),
          faixa_interpretacao: { codigo: 'leve', rotulo: 'Leve' },
        },
        questionario_versao: {
          versao: '1.0.0',
          questionario: { id: 4, nome: 'PHQ-9', ordem: 1 },
        },
      },
    ])

    const resposta = await request(app)
      .get('/dashboard/resumo?dataInicio=2026-10-01&dataFim=2026-10-07')
      .set('Authorization', 'Bearer usuario-10')

    expect(resposta.status).toBe(200)
    expect(resposta.body.resumo).toEqual({
      diasRegistrados: 3,
      humorPredominante: 'bom',
      mediaIntensidade: 4.5,
      mediaSonoHoras: 6.5,
    })
    expect(resposta.body.serieSono).toEqual([
      { data: '2026-10-01', horas: 5.5, abaixoMinimo: true },
      { data: '2026-10-02', horas: 7.5, abaixoMinimo: false },
      { data: '2026-10-03', horas: 6.5, abaixoMinimo: false },
    ])
    expect(resposta.body.fatores).toEqual({
      sonoHoras: { media: 6.5, registros: 3 },
      estudou: { diasSim: 2, diasNao: 1, totalDiasPeriodo: 7 },
      atividadeFisica: { diasSim: 2, diasNao: 1, totalDiasPeriodo: 7 },
      relacoes: { media: 4.5, registros: 2 },
    })
    expect(resposta.body.evolucaoQuestionarios).toEqual([
      {
        questionarioId: 4,
        questionarioNome: 'PHQ-9',
        marcos: [
          {
            etapa: 'inicio',
            data: '2026-10-01',
            pontuacao: 12,
            faixaCodigo: 'moderado',
            faixaRotulo: 'Moderado',
            versao: '1.0.0',
          },
          {
            etapa: 'fim',
            data: '2026-10-07',
            pontuacao: 6,
            faixaCodigo: 'leve',
            faixaRotulo: 'Leve',
            versao: '1.0.0',
          },
        ],
      },
    ])
    expect(resposta.body.primeiroRegistro).toBeNull()
  })
})
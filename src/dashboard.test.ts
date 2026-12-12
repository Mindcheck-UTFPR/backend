import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

process.env.NODE_ENV ??= 'test'
process.env.PORT ??= '3000'
process.env.CORS_ORIGIN ??= 'http://localhost:5173'
process.env.DATABASE_URL ??= 'postgresql://mindcheck:mindcheck@localhost:5432/mindcheck'
process.env.JWT_SEGREDO ??= 'segredo-de-teste-com-32-caracteres-ok'
process.env.JWT_ACCESS_SEGUNDOS ??= '900'
process.env.REFRESH_DIAS ??= '7'
process.env.TERMOS_VERSAO ??= '1.0'

vi.mock('./config/prisma.js', () => ({
  prisma: {
    sessao: { findUnique: vi.fn() },
    checkin_diario: { findMany: vi.fn() },
    avaliacao: { findMany: vi.fn() },
  },
}))

const { prisma } = await import('./config/prisma.js')
const { app } = await import('./app.js')
const { emitirAccessToken } = await import('./utils/tokens.js')

const usuario = { id: 7, nome: 'Conta Teste', email: 'teste@example.test', papel: 'usuario' as const }

describe('dashboard resumo', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(prisma.sessao.findUnique).mockResolvedValue({
      id: 4,
      usuario_id: 7,
      usuario,
      expira_em: new Date(Date.now() + 86_400_000),
    } as never)
    vi.mocked(prisma.checkin_diario.findMany).mockResolvedValue([])
    vi.mocked(prisma.avaliacao.findMany).mockResolvedValue([])
  })

  it('exige sessão', async () => {
    const resposta = await request(app).get('/dashboard/resumo')
    expect(resposta.status).toBe(401)
    expect(resposta.headers['cache-control']).toBe('no-store')
  })

  it('recusa mês futuro, combinação de filtros e janela acima de 365 dias', async () => {
    const token = await emitirAccessToken(usuario, 4)
    const futuro = await request(app).get('/dashboard/resumo?mes=2099-01').auth(token, { type: 'bearer' })
    const mistura = await request(app).get('/dashboard/resumo?mes=2026-11&dataInicio=2026-11-01&dataFim=2026-11-02').auth(token, { type: 'bearer' })
    const longa = await request(app).get('/dashboard/resumo?dataInicio=2020-01-01&dataFim=2024-01-01').auth(token, { type: 'bearer' })
    expect(futuro.status).toBe(400)
    expect(mistura.status).toBe(400)
    expect(longa.status).toBe(400)
    expect(prisma.checkin_diario.findMany).not.toHaveBeenCalled()
  })

  it('devolve vazio sem transformar ausência em zero', async () => {
    const token = await emitirAccessToken(usuario, 4)
    const resposta = await request(app).get('/dashboard/resumo?dataInicio=2026-12-01&dataFim=2026-12-02').auth(token, { type: 'bearer' })
    expect(resposta.status).toBe(200)
    expect(resposta.body.resumo).toEqual({
      diasRegistrados: 0,
      humorPredominante: null,
      mediaIntensidade: null,
      mediaSonoHoras: null,
    })
    expect(resposta.body.primeiroRegistro).toBeNull()
    expect(resposta.body.evolucaoQuestionarios).toEqual([])
    expect(prisma.checkin_diario.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ usuario_id: 7 }),
    }))
    expect(prisma.avaliacao.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ usuario_id: 7 }),
      orderBy: [{ concluida_em: 'asc' }, { id: 'asc' }],
    }))
  })

  it('ignora intensidade vazia e marca sono abaixo de 6 horas', async () => {
    vi.mocked(prisma.checkin_diario.findMany).mockResolvedValue([
      {
        data: new Date('2026-12-01T00:00:00.000Z'),
        humor: 'bom',
        intensidade: null,
        sono_horas: 5.5,
        estudou: true,
        atividade_fisica: null,
        relacoes: null,
      },
    ] as never)
    vi.mocked(prisma.avaliacao.findMany).mockResolvedValue([
      {
        concluida_em: new Date('2026-12-01T15:00:00.000Z'),
        questionario_versao: { questionario_id: 3, versao: '1.0', questionario: { nome: 'Instrumento autorizado' } },
        resultado: { pontuacao: 9, faixa_interpretacao: { codigo: 'faixa-1', rotulo: 'Faixa orientativa' } },
      },
      {
        concluida_em: new Date('2026-12-02T02:59:59.000Z'),
        questionario_versao: { questionario_id: 3, versao: '2.0', questionario: { nome: 'Instrumento autorizado' } },
        resultado: { pontuacao: 11, faixa_interpretacao: { codigo: 'faixa-2', rotulo: 'Outra faixa' } },
      },
    ] as never)
    const token = await emitirAccessToken(usuario, 4)
    const resposta = await request(app).get('/dashboard/resumo?dataInicio=2026-12-01&dataFim=2026-12-02').auth(token, { type: 'bearer' })
    expect(resposta.body.resumo.mediaIntensidade).toBeNull()
    expect(resposta.body.resumo.mediaSonoHoras).toBe(5.5)
    expect(resposta.body.serieSono[0]).toEqual({ data: '2026-12-01', horas: 5.5, abaixoMinimo: true })
    expect(resposta.body.primeiroRegistro.humor).toBe('bom')
    expect(resposta.body.evolucaoQuestionarios[0]).toEqual({
      questionarioId: 3,
      questionarioNome: 'Instrumento autorizado',
      marcos: [
        { etapa: 'inicio', data: '2026-12-01', pontuacao: 9, faixaCodigo: 'faixa-1', faixaRotulo: 'Faixa orientativa', versao: '1.0' },
        { etapa: 'fim', data: '2026-12-01', pontuacao: 11, faixaCodigo: 'faixa-2', faixaRotulo: 'Outra faixa', versao: '2.0' },
      ],
    })
    expect(resposta.body.evolucaoQuestionarios[0]).not.toHaveProperty('tendencia')
  })
})

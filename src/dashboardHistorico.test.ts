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

describe('dashboard historico (MIND-67)', () => {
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

  it('exige sessão e devolve Cache-Control: no-store', async () => {
    const resposta = await request(app).get('/dashboard/historico')
    expect(resposta.status).toBe(401)
    expect(resposta.headers['cache-control']).toBe('no-store')
  })

  it('recusa paginação, tipo ou período inválidos com 400 ENTRADA_INVALIDA', async () => {
    const token = await emitirAccessToken(usuario, 4)
    const paginaZero = await request(app).get('/dashboard/historico?pagina=0').auth(token, { type: 'bearer' })
    const tipoInvalido = await request(app).get('/dashboard/historico?tipo=invalido').auth(token, { type: 'bearer' })
    const mesFuturo = await request(app).get('/dashboard/historico?mes=2099-01').auth(token, { type: 'bearer' })

    expect(paginaZero.status).toBe(400)
    expect(paginaZero.body.erro.codigo).toBe('ENTRADA_INVALIDA')
    expect(tipoInvalido.status).toBe(400)
    expect(tipoInvalido.body.erro.codigo).toBe('ENTRADA_INVALIDA')
    expect(mesFuturo.status).toBe(400)
    expect(mesFuturo.body.erro.codigo).toBe('ENTRADA_INVALIDA')
    expect(prisma.checkin_diario.findMany).not.toHaveBeenCalled()
  })

  it('combina check-ins e avaliações ordenados decrescentemente e pagina com temProxima', async () => {
    vi.mocked(prisma.checkin_diario.findMany).mockResolvedValue([
      {
        id: 10,
        usuario_id: 7,
        data: new Date('2026-10-10T00:00:00.000Z'),
        criado_em: new Date('2026-10-10T12:00:00.000Z'),
        humor: 'bom',
        intensidade: 4,
        sono_horas: 7.5,
        estudou: true,
        atividade_fisica: false,
        relacoes: 4,
        eventos: 'Dia produtivo',
      },
      {
        id: 9,
        usuario_id: 7,
        data: new Date('2026-10-08T00:00:00.000Z'),
        criado_em: new Date('2026-10-08T11:00:00.000Z'),
        humor: 'neutro',
        intensidade: null,
        sono_horas: null,
        estudou: null,
        atividade_fisica: null,
        relacoes: null,
        eventos: '   ',
      },
    ] as never)

    vi.mocked(prisma.avaliacao.findMany).mockResolvedValue([
      {
        id: 21,
        concluida_em: new Date('2026-10-09T15:30:00.000Z'),
        questionario_versao: {
          versao: '1.0',
          questionario_id: 2,
          questionario: { nome: 'PHQ-9' },
        },
        resultado: {
          pontuacao: 8,
          faixa_interpretacao: { codigo: 'leve', rotulo: 'Sintomas leves' },
        },
      },
    ] as never)

    const token = await emitirAccessToken(usuario, 4)
    const resposta = await request(app)
      .get('/dashboard/historico?mes=2026-10&pagina=1&limite=2')
      .auth(token, { type: 'bearer' })

    expect(resposta.status).toBe(200)
    expect(resposta.body.paginacao).toEqual({
      pagina: 1,
      limite: 2,
      temProxima: true,
      temAnterior: false,
    })
    expect(resposta.body.itens).toHaveLength(2)
    expect(resposta.body.itens[0]).toMatchObject({
      tipo: 'checkin',
      id: 10,
      data: '2026-10-10',
      temEventos: true,
    })
    expect(resposta.body.itens[1]).toMatchObject({
      tipo: 'avaliacao',
      id: 21,
      data: '2026-10-09',
      questionarioNome: 'PHQ-9',
      versao: '1.0',
      pontuacao: 8,
      faixaCodigo: 'leve',
    })
    expect(resposta.body.itens[0]).not.toHaveProperty('eventos')
  })

  it('filtra apenas avaliações quando tipo=avaliacao sem consultar check-ins', async () => {
    const token = await emitirAccessToken(usuario, 4)
    const resposta = await request(app)
      .get('/dashboard/historico?mes=2026-10&tipo=avaliacao')
      .auth(token, { type: 'bearer' })

    expect(resposta.status).toBe(200)
    expect(prisma.checkin_diario.findMany).not.toHaveBeenCalled()
    expect(resposta.body.filtro).toEqual({ tipo: 'avaliacao' })
    expect(resposta.body.itens).toEqual([])
  })
})
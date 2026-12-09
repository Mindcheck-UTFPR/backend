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
    recuperacao_acesso: { deleteMany: vi.fn() },
    sessao: { findUnique: vi.fn(), deleteMany: vi.fn() },
    pedido_privacidade: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    usuario: { findUnique: vi.fn(), update: vi.fn() },
    checkin_diario: { findMany: vi.fn() },
    avaliacao: { findMany: vi.fn() },
    publicacao_questionario: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

const { prisma } = await import('./config/prisma.js')
const { app } = await import('./app.js')
const { emitirAccessToken } = await import('./utils/tokens.js')

const usuario = { id: 7, nome: 'Conta Teste', email: 'teste@example.test', papel: 'usuario' as const, senha_hash: 'sal.segredo', termos_aceitos_em: new Date('2026-01-01T00:00:00.000Z'), termos_versao: '1.0', criado_em: new Date('2026-01-01T00:00:00.000Z') }
const protocolo = 'ab'.repeat(16)
const prazo = new Date(Date.now() + 60_000)

function pedido(parcial: Record<string, unknown> = {}) {
  return {
    protocolo,
    estado: 'pronto',
    prazo_em: prazo,
    resultado: 'Cópia disponível.',
    usuario_id: 7,
    tipo: 'exportacao',
    ...parcial,
  }
}

describe('privacidade da própria conta', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(prisma.sessao.findUnique).mockResolvedValue({ id: 4, usuario_id: 7, usuario, expira_em: new Date(Date.now() + 86_400_000) } as never)
    vi.mocked(prisma.pedido_privacidade.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.pedido_privacidade.updateMany).mockResolvedValue({ count: 0 })
    vi.mocked(prisma.pedido_privacidade.create).mockImplementation((async (args: { data: Record<string, unknown> }) => ({ id: 1, ...args.data })) as never)
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma)) as never)
    vi.mocked(prisma.usuario.update).mockResolvedValue({} as never)
    vi.mocked(prisma.sessao.deleteMany).mockResolvedValue({ count: 1 })
  })

  it('exige sessão para consultar e para confirmar a exclusão', async () => {
    const consulta = await request(app).get('/privacidade')
    const exclusao = await request(app).post('/privacidade/exclusao').send({ confirmar: true })
    expect(consulta.status).toBe(401)
    expect(exclusao.status).toBe(401)
    expect(consulta.headers['cache-control']).toBe('no-store')
    expect(prisma.usuario.update).not.toHaveBeenCalled()
  })

  it('registra uma cópia da própria conta e não abre outra enquanto ela estiver disponível', async () => {
    const token = await emitirAccessToken(usuario, 4)
    const criada = await request(app).post('/privacidade/exportacao').auth(token, { type: 'bearer' })
    expect(criada.status).toBe(200)
    expect(criada.body.estado).toBe('pronto')
    expect(criada.body.protocolo).toMatch(/^[a-f0-9]{32}$/)
    expect(criada.body.resultado).toContain('24 horas')
    expect(vi.mocked(prisma.pedido_privacidade.create).mock.calls[0][0].data.usuario_id).toBe(7)

    vi.mocked(prisma.pedido_privacidade.findFirst).mockResolvedValue(pedido({ protocolo: criada.body.protocolo }) as never)
    const repetida = await request(app).post('/privacidade/exportacao').auth(token, { type: 'bearer' })
    expect(repetida.body.protocolo).toBe(criada.body.protocolo)
    expect(prisma.pedido_privacidade.create).toHaveBeenCalledTimes(1)
  })

  it('entrega só os dados da conta e esconde a senha', async () => {
    const token = await emitirAccessToken(usuario, 4)
    vi.mocked(prisma.pedido_privacidade.findUnique).mockResolvedValue(pedido() as never)
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue(usuario as never)
    vi.mocked(prisma.checkin_diario.findMany).mockResolvedValue([{ data: new Date('2026-12-01T00:00:00.000Z'), humor: 'bom', intensidade: null, sono_horas: null, estudou: true, atividade_fisica: null, relacoes: null, eventos: 'aula', criado_em: new Date('2026-12-01T12:00:00.000Z'), editado_em: null }] as never)
    vi.mocked(prisma.avaliacao.findMany).mockResolvedValue([])
    vi.mocked(prisma.publicacao_questionario.findMany).mockResolvedValue([])
    const propria = await request(app).get(`/privacidade/exportacao/${protocolo}`).auth(token, { type: 'bearer' })
    expect(propria.status).toBe(200)
    expect(propria.body.checkins[0].eventos).toBe('aula')
    expect(JSON.stringify(propria.body)).not.toContain('senha_hash')
    expect(JSON.stringify(propria.body)).not.toContain('sal.segredo')
    const filtro = vi.mocked(prisma.checkin_diario.findMany).mock.calls[0]?.[0]
    expect(filtro?.where).toEqual({ usuario_id: 7 })

    vi.mocked(prisma.pedido_privacidade.findUnique).mockResolvedValue(pedido({ usuario_id: 9 }) as never)
    const alheia = await request(app).get(`/privacidade/exportacao/${protocolo}`).auth(token, { type: 'bearer' })
    expect(alheia.status).toBe(404)
    expect(alheia.body.erro.codigo).toBe('PEDIDO_NAO_ENCONTRADO')
  })

  it('não anonimiza sem confirmação e preserva check-ins e respostas', async () => {
    const token = await emitirAccessToken(usuario, 4)
    const recusada = await request(app).post('/privacidade/exclusao').auth(token, { type: 'bearer' }).send({})
    expect(recusada.status).toBe(400)
    expect(recusada.body.erro.codigo).toBe('ENTRADA_INVALIDA')
    expect(prisma.usuario.update).not.toHaveBeenCalled()

    const aceita = await request(app).post('/privacidade/exclusao').auth(token, { type: 'bearer' }).send({ confirmar: true })
    expect(aceita.status).toBe(200)
    expect(aceita.body.estado).toBe('concluido')
    expect(aceita.body.resultado).toContain('não foram apagados')
    expect(prisma.usuario.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 7 },
      data: expect.objectContaining({ nome: 'Conta anonimizada', email: 'anonimizado-7@conta.invalid' }),
    }))
    expect(prisma.recuperacao_acesso.deleteMany).toHaveBeenCalledWith({ where: { usuario_id: 7 } })
    expect(prisma.sessao.deleteMany).toHaveBeenCalledWith({ where: { usuario_id: 7 } })
    expect(prisma.checkin_diario.findMany).not.toHaveBeenCalled()
    expect(prisma.avaliacao.findMany).not.toHaveBeenCalled()
  })
})

import { createHash } from 'node:crypto'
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

const tokenConhecido = Buffer.alloc(32, 7).toString('base64url')

vi.mock('node:crypto', async () => {
  const atual = await vi.importActual<typeof import('node:crypto')>('node:crypto')
  return {
    ...atual,
    randomBytes: (tamanho: number) => (tamanho === 32 ? Buffer.alloc(32, 7) : atual.randomBytes(tamanho)),
  }
})

vi.mock('./config/prisma.js', () => ({
  prisma: {
    usuario: { findUnique: vi.fn(), update: vi.fn() },
    recuperacao_acesso: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    sessao: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

const { prisma } = await import('./config/prisma.js')
const { app } = await import('./app.js')

describe('recuperação de acesso', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(prisma.recuperacao_acesso.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.recuperacao_acesso.create).mockResolvedValue({ id: 1 } as never)
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: typeof prisma) => Promise<void>) => fn(prisma)) as never)
    vi.mocked(prisma.recuperacao_acesso.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.usuario.update).mockResolvedValue({} as never)
    vi.mocked(prisma.sessao.deleteMany).mockResolvedValue({ count: 1 })
  })

  it('responde igual para conta existente e inexistente', async () => {
    vi.mocked(prisma.usuario.findUnique).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 7 } as never)
    const ausente = await request(app).post('/auth/recuperacao').send({ email: 'ausente@example.test' })
    const existente = await request(app).post('/auth/recuperacao').send({ email: 'conta@example.test' })
    expect(ausente.status).toBe(200)
    expect(existente.status).toBe(200)
    expect(ausente.body).toEqual({ tentarNovamenteEm: 60 })
    expect(existente.body).toEqual(ausente.body)
    expect(JSON.stringify(existente.body)).not.toContain(tokenConhecido)
    expect(vi.mocked(prisma.recuperacao_acesso.create).mock.calls[0][0].data.usuario_id).toBeNull()
    expect(vi.mocked(prisma.recuperacao_acesso.create).mock.calls[1][0].data.usuario_id).toBe(7)
  })

  it('recusa um novo pedido dentro da espera', async () => {
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.recuperacao_acesso.findFirst).mockResolvedValue({ criado_em: new Date() } as never)
    const resposta = await request(app).post('/auth/recuperacao').send({ email: 'conta@example.test' })
    expect(resposta.status).toBe(429)
    expect(resposta.body.erro.codigo).toBe('LIMITE_RECUPERACAO')
    expect(resposta.body.erro.detalhes[0].campo).toBe('tentarNovamenteEm')
  })

  it('redefine a senha uma vez e encerra as sessões', async () => {
    const hash = createHash('sha256').update(tokenConhecido).digest('hex')
    vi.mocked(prisma.recuperacao_acesso.findUnique).mockResolvedValue({
      id: 3,
      usuario_id: 7,
      expira_em: new Date(Date.now() + 60_000),
      usado_em: null,
    } as never)
    const resposta = await request(app).post('/auth/recuperacao/confirmar').send({ token: tokenConhecido, senha: 'senha-nova-ok' })
    expect(resposta.status).toBe(204)
    expect(prisma.recuperacao_acesso.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { token_hash: hash } }))
    expect(prisma.usuario.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7 } }))
    expect(prisma.sessao.deleteMany).toHaveBeenCalledWith({ where: { usuario_id: 7 } })
  })

  it('trata token ausente, usado ou sem conta da mesma forma', async () => {
    vi.mocked(prisma.recuperacao_acesso.findUnique).mockResolvedValue(null)
    const resposta = await request(app).post('/auth/recuperacao/confirmar').send({ token: tokenConhecido, senha: 'senha-nova-ok' })
    expect(resposta.status).toBe(400)
    expect(resposta.body.erro.codigo).toBe('TOKEN_INVALIDO')
    expect(prisma.usuario.update).not.toHaveBeenCalled()
  })

  it('recusa token expirado sem alterar a senha nem encerrar sessões', async () => {
    vi.mocked(prisma.recuperacao_acesso.findUnique).mockResolvedValue({
      id: 3,
      usuario_id: 7,
      expira_em: new Date(Date.now() - 60_000),
      usado_em: null,
    } as never)

    const resposta = await request(app)
      .post('/auth/recuperacao/confirmar')
      .send({ token: tokenConhecido, senha: 'senha-nova-ok' })

    expect(resposta.status).toBe(400)
    expect(resposta.body.erro.codigo).toBe('TOKEN_INVALIDO')
    expect(prisma.usuario.update).not.toHaveBeenCalled()
    expect(prisma.sessao.deleteMany).not.toHaveBeenCalled()
  })
})

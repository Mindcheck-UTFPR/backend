import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

process.env.NODE_ENV ??= 'test'
process.env.PORT ??= '3000'
process.env.CORS_ORIGIN ??= 'http://localhost:5173'
process.env.DATABASE_URL ??= 'postgresql://mindcheck:mindcheck@localhost:5432/mindcheck'
process.env.JWT_SEGREDO ??= 'segredo-de-teste-com-32-caracteres-ok'
process.env.JWT_ACCESS_SEGUNDOS ??= '900'
process.env.REFRESH_DIAS ??= '7'
process.env.TERMOS_VERSAO ??= '1.0'
process.env.TERMOS_URL ??= 'https://example.test/termos-fixture'

vi.mock('./config/prisma.js', () => ({
  prisma: {
    usuario: { findUnique: vi.fn(), update: vi.fn() },
    sessao: { findUnique: vi.fn() },
    checkin_diario: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
    avaliacao: { findFirst: vi.fn() },
    questionario: { create: vi.fn(), findMany: vi.fn() },
    publicacao_questionario: { findMany: vi.fn() },
  },
}))

const { prisma } = await import('./config/prisma.js')
const { app } = await import('./app.js')
const { emitirAccessToken } = await import('./utils/tokens.js')

const senha = 'segredo-checklist-k9m2'
const humor = 'humor-checklist-p3n7'
const resposta = 'resposta-checklist-b6t1'
const tokenFalso = 'token-checklist-q4w8'

const estudante = {
  id: 7,
  nome: 'Conta Estudante',
  email: 'estudante@example.test',
  papel: 'usuario' as const,
}

const outraConta = {
  id: 8,
  nome: 'Outra Conta',
  email: 'outra@example.test',
  papel: 'usuario' as const,
}

describe('checklist de segurança da API', () => {
  const registros: unknown[][] = []

  beforeEach(() => {
    vi.resetAllMocks()
    registros.length = 0
    for (const metodo of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, metodo).mockImplementation((...args: unknown[]) => {
        registros.push(args)
      })
    }
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.sessao.findUnique).mockImplementation((({ where }: { where: { id: number } }) => {
      if (where.id === 4) {
        return Promise.resolve({ id: 4, usuario_id: 7, usuario: estudante, expira_em: new Date(Date.now() + 86400000) })
      }
      if (where.id === 5) {
        return Promise.resolve({ id: 5, usuario_id: 8, usuario: outraConta, expira_em: new Date(Date.now() + 86400000) })
      }
      return Promise.resolve(null)
    }) as never)
    vi.mocked(prisma.avaliacao.findFirst).mockResolvedValue(null)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('nega tentativa indevida e não registra senha, token, humor nem resposta', async () => {
    const tokenEstudante = await emitirAccessToken(estudante, 4)
    const tokenOutraConta = await emitirAccessToken(outraConta, 5)
    const saidas: unknown[] = []

    const login = await request(app).post('/auth/login').send({
      email: 'pessoa@example.test',
      senha,
      humor,
      resposta,
    })
    saidas.push(login.body)
    expect(login.status).toBe(401)
    expect(login.body.erro.codigo).toBe('CREDENCIAIS_INVALIDAS')

    const checkin = await request(app).post('/checkins').send({
      humor,
      observacao: resposta,
      senha,
    })
    saidas.push(checkin.body)
    expect(checkin.status).toBe(401)
    expect(checkin.body.erro.codigo).toBe('SESSAO_INVALIDA')
    expect(prisma.checkin_diario.create).not.toHaveBeenCalled()

    const avaliacaoSemSessao = await request(app).put('/avaliacoes/20').send({
      respostas: [{ perguntaId: 1, texto: resposta }],
      senha,
    })
    saidas.push(avaliacaoSemSessao.body)
    expect(avaliacaoSemSessao.status).toBe(401)
    expect(prisma.avaliacao.findFirst).not.toHaveBeenCalled()

    const tokenInvalido = await request(app).get('/checkins/hoje').set('Authorization', `Bearer ${tokenFalso}`)
    saidas.push(tokenInvalido.body)
    expect(tokenInvalido.status).toBe(401)
    expect(tokenInvalido.body.erro.codigo).toBe('SESSAO_INVALIDA')

    const admin = await request(app).post('/admin/questionarios').auth(tokenEstudante, { type: 'bearer' }).send({
      nome: 'Instrumento',
      enunciado: resposta,
      senha,
    })
    saidas.push(admin.body)
    expect(admin.status).toBe(403)
    expect(admin.body.erro.codigo).toBe('ACESSO_NEGADO')
    expect(prisma.questionario.create).not.toHaveBeenCalled()

    const auditoria = await request(app).get('/admin/auditoria').auth(tokenEstudante, { type: 'bearer' })
    saidas.push(auditoria.body)
    expect(auditoria.status).toBe(403)
    expect(prisma.publicacao_questionario.findMany).not.toHaveBeenCalled()

    const perfil = await request(app).patch('/auth/me').auth(tokenEstudante, { type: 'bearer' }).send({
      nome: 'Conta Estudante',
      email: 'estudante@example.test',
      senha,
      humor,
    })
    saidas.push(perfil.body)
    expect(perfil.status).toBe(400)
    expect(perfil.body.erro.codigo).toBe('ENTRADA_INVALIDA')
    expect(prisma.usuario.update).not.toHaveBeenCalled()

    const alheia = await request(app).get('/avaliacoes/20').auth(tokenOutraConta, { type: 'bearer' })
    saidas.push(alheia.body)
    expect(alheia.status).toBe(404)
    expect(alheia.body.erro.codigo).toBe('AVALIACAO_NAO_ENCONTRADA')
    expect(prisma.avaliacao.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 20, usuario_id: 8 },
    }))

    const registro = JSON.stringify({ saidas, registros })
    expect(registro).not.toContain(senha)
    expect(registro).not.toContain(humor)
    expect(registro).not.toContain(resposta)
    expect(registro).not.toContain(tokenFalso)
    expect(registro).not.toContain(tokenEstudante)
    expect(registro).not.toContain(tokenOutraConta)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const estado = vi.hoisted(() => ({
  modo: 'test',
  cors: 'https://mindcheck.example.test',
  sendMail: vi.fn(async () => ({})),
  createTransport: vi.fn(),
}))
vi.mock('nodemailer', () => ({ default: { createTransport: estado.createTransport } }))
vi.mock('./config/env.js', () => ({ env: { NODE_ENV: estado.modo, CORS_ORIGIN: estado.cors } }))

const prefixo = 'RECUPERACAO_'
const chaves = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'PUBLIC_URL']
function configurar(valores: Record<string, string>) {
  for (const [chave, valor] of Object.entries(valores)) vi.stubEnv(prefixo + chave, valor)
}
const config = {
  SMTP_HOST: 'smtp.example.test', SMTP_PORT: '2465', SMTP_SECURE: 'true',
  SMTP_USER: 'fixture', SMTP_PASSWORD: 'fixture', SMTP_FROM: 'no-reply@example.test',
  PUBLIC_URL: 'https://mindcheck.example.test/password-recovery',
}
const carregar = () => import('./services/recuperacaoEmail.js')

describe('entrega de recuperação', () => {
  beforeEach(() => {
    vi.resetModules()
    estado.modo = 'test'
    estado.createTransport.mockReset().mockReturnValue({ sendMail: estado.sendMail })
    estado.sendMail.mockClear()
    for (const chave of chaves) vi.stubEnv(prefixo + chave, '')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('fica desabilitada sem configuração', async () => {
    estado.modo = 'production'
    const smtp = await carregar()
    expect(smtp.smtpRecuperacaoConfigurado).toBe(false)
    expect(estado.createTransport).not.toHaveBeenCalled()
  })

  it('valida origem do link em produção', async () => {
    estado.modo = 'production'
    configurar({ ...config, PUBLIC_URL: 'https://outra-origem.example.test/password-recovery' })
    await expect(carregar()).rejects.toThrow('deve ser a do frontend')
  })

  it('usa TLS autenticado e entrega o link sintético para a conta', async () => {
    estado.modo = 'production'
    configurar(config)
    const smtp = await carregar()
    await smtp.enviarEmailRecuperacao('conta@example.test', 'token-fixture')
    expect(estado.createTransport).toHaveBeenCalledWith(expect.objectContaining({
      port: 2465, secure: true, auth: { user: 'fixture', pass: 'fixture' },
    }))
    expect(estado.sendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: 'no-reply@example.test', to: 'conta@example.test',
      text: expect.stringContaining('https://mindcheck.example.test/password-recovery#token=token-fixture'),
    }))
  })

  it('exige STARTTLS em produção quando TLS implícito estiver desativado', async () => {
    estado.modo = 'production'
    configurar({ ...config, SMTP_PORT: '587', SMTP_SECURE: 'false' })
    await carregar()
    expect(estado.createTransport).toHaveBeenCalledWith(expect.objectContaining({
      port: 587, secure: false, requireTLS: true,
    }))
  })
})

import nodemailer from 'nodemailer'
import { env } from '../config/env.js'

const prod = env.NODE_ENV === 'production'
const host = process.env.RECUPERACAO_SMTP_HOST?.trim()
const secureRaw = process.env.RECUPERACAO_SMTP_SECURE
const seguro = secureRaw?.toLowerCase() === 'true'
const portaRaw = process.env.RECUPERACAO_SMTP_PORT
const porta = Number(portaRaw || (seguro ? 465 : 587))
const user = process.env.RECUPERACAO_SMTP_USER
const pass = process.env.RECUPERACAO_SMTP_PASSWORD
const from = process.env.RECUPERACAO_SMTP_FROM?.trim()
const publica = process.env.RECUPERACAO_PUBLIC_URL?.trim()

let transporte: ReturnType<typeof nodemailer.createTransport> | null = null
let urlBase: string | null = null
if (host || secureRaw || portaRaw || user || pass || from || publica) {
  if (!host || !from || !publica || !Number.isInteger(porta) || porta < 1 || porta > 65535 ||
    Boolean(user) !== Boolean(pass) || (prod && !user) || (secureRaw && !/^(true|false)$/i.test(secureRaw))) {
    throw new Error('Configuração de SMTP de recuperação inválida ou incompleta')
  }
  let url: URL
  try {
    url = new URL(publica)
  } catch {
    throw new Error('RECUPERACAO_PUBLIC_URL inválida')
  }
  if ((url.protocol !== 'https:' && (prod || url.protocol !== 'http:')) ||
    url.username || url.password || url.search || url.hash || url.pathname !== '/password-recovery') {
    throw new Error('RECUPERACAO_PUBLIC_URL deve apontar para /password-recovery (HTTPS em produção)')
  }
  if (prod && url.origin !== env.CORS_ORIGIN) {
    throw new Error('A origem de RECUPERACAO_PUBLIC_URL deve ser a do frontend')
  }
  urlBase = url.href
  transporte = nodemailer.createTransport({
    host, port: porta, secure: seguro, requireTLS: prod && !seguro,
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    disableFileAccess: true, disableUrlAccess: true,
  })
}

export const smtpRecuperacaoConfigurado = transporte !== null

export async function enviarEmailRecuperacao(email: string, token: string): Promise<void> {
  if (!transporte || !urlBase || !from) throw new Error('SMTP de recuperação não configurado')
  const url = new URL(urlBase)
  // O fragmento é lido pelo frontend e não segue no GET nem em seus logs.
  url.hash = new URLSearchParams({ token }).toString()
  await transporte.sendMail({
    from, to: email, subject: 'Redefinição de senha do Mindcheck',
    text: `Para redefinir sua senha no Mindcheck, abra este link em até 30 minutos:\n${url.href}\n\nSe você não solicitou, ignore esta mensagem.`,
  })
}

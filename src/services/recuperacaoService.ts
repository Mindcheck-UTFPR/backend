import { createHash, randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { prisma } from '../config/prisma.js'
import { env } from '../config/env.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'
import { gerarHashSenha } from '../utils/senha.js'
import { enviarEmailRecuperacao, smtpRecuperacaoConfigurado } from './recuperacaoEmail.js'

const ESPERA_MS = 60_000
const VALIDADE_MS = 30 * 60_000

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

async function gravarLinkLocal(url: string, expiraEm: Date): Promise<void> {
  if (env.NODE_ENV !== 'development') return
  await writeFile(
    path.join(process.cwd(), '.recuperacao-local.json'),
    JSON.stringify({ url, expiraEm: expiraEm.toISOString() }),
    { encoding: 'utf8', mode: 0o600 },
  )
}

export async function solicitarRecuperacao(email: string): Promise<{ tentarNovamenteEm: number }> {
  if (env.NODE_ENV === 'production' && !smtpRecuperacaoConfigurado) {
    throw new ErroAplicacao(503, 'RECUPERACAO_INDISPONIVEL', 'A recuperação de senha está temporariamente indisponível.')
  }
  const agora = new Date()
  const recente = await prisma.recuperacao_acesso.findFirst({
    where: { email_normalizado: email, criado_em: { gt: new Date(agora.getTime() - ESPERA_MS) } },
    orderBy: { criado_em: 'desc' },
    select: { criado_em: true },
  })
  if (recente) {
    const segundos = Math.max(1, Math.ceil((recente.criado_em.getTime() + ESPERA_MS - agora.getTime()) / 1000))
    throw new ErroAplicacao(429, 'LIMITE_RECUPERACAO', 'Muitas tentativas. Aguarde antes de tentar novamente.', [
      { campo: 'tentarNovamenteEm', mensagem: String(segundos) },
    ])
  }

  const usuario = await prisma.usuario.findUnique({ where: { email }, select: { id: true } })
  const token = randomBytes(32).toString('base64url')
  const expiraEm = new Date(agora.getTime() + VALIDADE_MS)
  await prisma.recuperacao_acesso.create({
    data: {
      email_normalizado: email,
      token_hash: hashToken(token),
      usuario_id: usuario?.id ?? null,
      expira_em: expiraEm,
    },
  })
  if (usuario) {
    if (smtpRecuperacaoConfigurado) {
      // A resposta é a mesma para qualquer endereço; não expor dados do relay ou do destinatário.
      void enviarEmailRecuperacao(email, token).catch(() => console.warn('Falha na entrega do e-mail de recuperação.'))
    } else {
      await gravarLinkLocal(`${env.CORS_ORIGIN}/password-recovery?token=${token}`, expiraEm)
    }
  }
  return { tentarNovamenteEm: 60 }
}

export async function confirmarRecuperacao(token: string, senha: string): Promise<void> {
  const registro = await prisma.recuperacao_acesso.findUnique({
    where: { token_hash: hashToken(token) },
    select: { id: true, usuario_id: true, expira_em: true, usado_em: true },
  })
  if (!registro?.usuario_id || registro.usado_em || registro.expira_em.getTime() <= Date.now()) {
    throw new ErroAplicacao(400, 'TOKEN_INVALIDO', 'Este link é inválido, expirou ou já foi usado.')
  }

  const usuarioId = registro.usuario_id
  const senhaHash = await gerarHashSenha(senha)
  const agora = new Date()
  await prisma.$transaction(async (transacao) => {
    const uso = await transacao.recuperacao_acesso.updateMany({
      where: { id: registro.id, usado_em: null, expira_em: { gt: agora } },
      data: { usado_em: agora },
    })
    if (uso.count !== 1) {
      throw new ErroAplicacao(400, 'TOKEN_INVALIDO', 'Este link é inválido, expirou ou já foi usado.')
    }
    await transacao.usuario.update({ where: { id: usuarioId }, data: { senha_hash: senhaHash } })
    await transacao.recuperacao_acesso.updateMany({
      where: { usuario_id: usuarioId, usado_em: null },
      data: { usado_em: agora },
    })
    await transacao.sessao.deleteMany({ where: { usuario_id: usuarioId } })
  })
}

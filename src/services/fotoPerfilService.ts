import { prisma } from '../config/prisma.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'

export async function consultarPerfilVisual(usuarioId: number) {
  const u = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { criado_em: true, foto: true, foto_atualizada_em: true } })
  if (!u) throw new ErroAplicacao(401, 'SESSAO_INVALIDA', 'Entre novamente para continuar.')
  return { criadoEm: u.criado_em.toISOString(), fotoAtualizadaEm: u.foto_atualizada_em?.toISOString() ?? null,
    fotoDataUrl: u.foto ? `data:image/jpeg;base64,${Buffer.from(u.foto).toString('base64')}` : null }
}
export async function salvarFotoPerfil(usuarioId: number, dados: unknown, tipo: string) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(tipo)) throw new ErroAplicacao(415, 'FORMATO_FOTO_INVALIDO', 'Escolha uma foto JPG, PNG ou WebP.')
  if (!Buffer.isBuffer(dados) || !dados.length || dados.length > 2 * 1024 * 1024) throw new ErroAplicacao(400, 'FOTO_INVALIDA', 'Envie uma imagem válida de até 2 MB.')
  const jpeg = dados[0] === 0xff && dados[1] === 0xd8 && dados[2] === 0xff
  const png = dados.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  const webp = dados.subarray(0, 4).toString() === 'RIFF' && dados.subarray(8, 12).toString() === 'WEBP'
  if (!jpeg && !png && !webp) throw new ErroAplicacao(400, 'FOTO_INVALIDA', 'Não foi possível abrir esta imagem.')
  let foto: Buffer
  try {
    const { default: sharp } = await import('sharp')
    const imagem = sharp(dados, { limitInputPixels: 16_000_000, failOn: 'warning' })
    const info = await imagem.metadata()
    if (info.format !== tipo.slice('image/'.length) || (info.pages ?? 1) !== 1) throw new Error('Formato não suportado')
    // Reencodar remove metadados (inclusive localização); nunca servir o arquivo original.
    foto = await imagem.rotate().resize(256, 256, { fit: 'cover' }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer()
    if (foto.length > 262144) throw new Error('Imagem muito grande')
  } catch { throw new ErroAplicacao(400, 'FOTO_INVALIDA', 'Não foi possível abrir esta imagem. Tente outra foto.') }
  await prisma.usuario.update({ where: { id: usuarioId }, data: { foto: new Uint8Array(foto), foto_atualizada_em: new Date() }, select: { id: true } })
  return consultarPerfilVisual(usuarioId)
}
export async function removerFotoPerfil(usuarioId: number) {
  await prisma.usuario.update({ where: { id: usuarioId }, data: { foto: null, foto_atualizada_em: null }, select: { id: true } })
  return consultarPerfilVisual(usuarioId)
}

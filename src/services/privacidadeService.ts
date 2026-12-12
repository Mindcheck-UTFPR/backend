import { randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../config/prisma.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'
import { gerarHashSenha } from '../utils/senha.js'

const DISPONIVEL_MS = 24 * 60 * 60 * 1000
const RESULTADO_EXPORTACAO = 'A cópia fica disponível por 24 horas e contém somente os dados desta conta. Esse prazo é o tempo para baixar o arquivo, não um prazo legal.'
const RESULTADO_EXPORTACAO_ENCERRADA = 'O prazo de 24 horas para baixar a cópia terminou. Nenhum dado da conta foi apagado.'
const RESULTADO_EXCLUSAO = 'O acesso à conta foi encerrado: nome, e-mail e senha foram anonimizados e as sessões foram revogadas. Check-ins, respostas, resultados e publicações não foram apagados, porque ainda não há regra de retenção que autorize essa exclusão.'

type TipoPedido = 'exportacao' | 'exclusao'
type EstadoPedido = 'recebido' | 'processando' | 'pronto' | 'concluido' | 'falhou'
type Pedido = {
  protocolo: string
  estado: EstadoPedido
  prazo_em: Date
  resultado: string
  usuario_id: number
  tipo: TipoPedido
}

export type PedidoPublico = {
  protocolo: string
  estado: EstadoPedido
  prazo: string
  resultado: string
}

function publico(pedido: Pedido): PedidoPublico {
  return {
    protocolo: pedido.protocolo,
    estado: pedido.estado,
    prazo: pedido.prazo_em.toISOString(),
    resultado: pedido.resultado,
  }
}

function texto(valor: unknown): string | null {
  if (valor == null) return null
  return String(valor)
}

async function encerrarCopiasVencidas(usuarioId: number): Promise<void> {
  const agora = new Date()
  await prisma.pedido_privacidade.updateMany({
    where: { usuario_id: usuarioId, tipo: 'exportacao', estado: 'pronto', prazo_em: { lte: agora } },
    data: { estado: 'concluido', concluido_em: agora, resultado: RESULTADO_EXPORTACAO_ENCERRADA },
  })
}

async function ultimo(usuarioId: number, tipo: TipoPedido): Promise<Pedido | null> {
  return prisma.pedido_privacidade.findFirst({
    where: { usuario_id: usuarioId, tipo },
    orderBy: { criado_em: 'desc' },
  })
}

export async function consultarPrivacidade(usuarioId: number): Promise<{ exportacao: PedidoPublico | null; exclusao: PedidoPublico | null }> {
  await encerrarCopiasVencidas(usuarioId)
  const [exportacao, exclusao] = await Promise.all([ultimo(usuarioId, 'exportacao'), ultimo(usuarioId, 'exclusao')])
  return { exportacao: exportacao ? publico(exportacao) : null, exclusao: exclusao ? publico(exclusao) : null }
}

export async function solicitarExportacao(usuarioId: number): Promise<PedidoPublico> {
  await encerrarCopiasVencidas(usuarioId)
  const aberto = await prisma.pedido_privacidade.findFirst({
    where: {
      usuario_id: usuarioId,
      tipo: 'exportacao',
      OR: [
        { estado: { in: ['recebido', 'processando'] } },
        { estado: 'pronto', prazo_em: { gt: new Date() } },
      ],
    },
    orderBy: { criado_em: 'desc' },
  })
  if (aberto) return publico(aberto)
  const criado = await prisma.pedido_privacidade.create({
    data: {
      protocolo: randomBytes(16).toString('hex'),
      usuario_id: usuarioId,
      tipo: 'exportacao',
      estado: 'pronto',
      prazo_em: new Date(Date.now() + DISPONIVEL_MS),
      resultado: RESULTADO_EXPORTACAO,
    },
  })
  return publico(criado)
}

export async function baixarExportacao(usuarioId: number, protocolo: string) {
  const pedido = await prisma.pedido_privacidade.findUnique({ where: { protocolo } })
  if (!pedido || pedido.usuario_id !== usuarioId || pedido.tipo !== 'exportacao') {
    throw new ErroAplicacao(404, 'PEDIDO_NAO_ENCONTRADO', 'Não encontramos essa cópia na sua conta.')
  }
  if (pedido.estado !== 'pronto' || pedido.prazo_em <= new Date()) {
    await encerrarCopiasVencidas(usuarioId)
    throw new ErroAplicacao(410, 'PRAZO_ENCERRADO', RESULTADO_EXPORTACAO_ENCERRADA)
  }

  const [conta, checkins, avaliacoes, publicacoes] = await Promise.all([
    prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: { id: true, nome: true, email: true, papel: true, termos_aceitos_em: true, termos_versao: true, criado_em: true, foto: true, foto_atualizada_em: true },
    }),
    prisma.checkin_diario.findMany({
      where: { usuario_id: usuarioId },
      orderBy: { data: 'asc' },
      select: { data: true, humor: true, intensidade: true, sono_horas: true, estudou: true, atividade_fisica: true, relacoes: true, eventos: true, criado_em: true, editado_em: true },
    }),
    prisma.avaliacao.findMany({
      where: { usuario_id: usuarioId },
      orderBy: { criado_em: 'asc' },
      select: {
        id: true,
        revisao: true,
        concluida_em: true,
        criado_em: true,
        questionario_versao: { select: { versao: true, questionario: { select: { nome: true } } } },
        resposta: { select: { texto: true, opcao_pergunta: { select: { texto: true, valor_numerico: true } }, pergunta: { select: { ordem: true, texto: true } } } },
        resultado: { select: { pontuacao: true, calculado_em: true, faixa_interpretacao: { select: { codigo: true, rotulo: true, texto_orientativo: true } } } },
      },
    }),
    prisma.publicacao_questionario.findMany({
      where: { usuario_id: usuarioId },
      orderBy: { ocorrido_em: 'asc' },
      select: { versao_id: true, operacao: true, ocorrido_em: true },
    }),
  ])
  if (!conta) throw new ErroAplicacao(404, 'PEDIDO_NAO_ENCONTRADO', 'Não encontramos essa cópia na sua conta.')

  return {
    aviso: 'Cópia dos dados desta conta. Não é documento de conformidade legal.',
    geradoEm: new Date().toISOString(),
    conta: {
      id: conta.id,
      nome: conta.nome,
      email: conta.email,
      papel: conta.papel,
      termosAceitosEm: conta.termos_aceitos_em.toISOString(),
      termosVersao: conta.termos_versao,
      criadoEm: conta.criado_em.toISOString(),
      ...(conta.foto ? { fotoDataUrl: `data:image/jpeg;base64,${Buffer.from(conta.foto).toString('base64')}`, fotoAtualizadaEm: conta.foto_atualizada_em?.toISOString() ?? null } : {}),
    },
    checkins: checkins.map((item) => ({
      data: item.data.toISOString().slice(0, 10),
      humor: item.humor,
      intensidade: item.intensidade,
      sonoHoras: texto(item.sono_horas),
      estudou: item.estudou,
      atividadeFisica: item.atividade_fisica,
      relacoes: item.relacoes,
      eventos: item.eventos,
      criadoEm: item.criado_em.toISOString(),
      editadoEm: item.editado_em?.toISOString() ?? null,
    })),
    avaliacoes: avaliacoes.map((item) => ({
      id: item.id,
      revisao: item.revisao,
      questionario: item.questionario_versao.questionario.nome,
      versao: item.questionario_versao.versao,
      concluidaEm: item.concluida_em?.toISOString() ?? null,
      criadoEm: item.criado_em.toISOString(),
      respostas: item.resposta.map((resposta) => ({
        ordem: resposta.pergunta.ordem,
        pergunta: resposta.pergunta.texto,
        opcao: resposta.opcao_pergunta?.texto ?? null,
        valor: resposta.opcao_pergunta?.valor_numerico ?? null,
        texto: resposta.texto,
      })),
      resultado: item.resultado
        ? {
            pontuacao: item.resultado.pontuacao,
            codigo: item.resultado.faixa_interpretacao.codigo,
            rotulo: item.resultado.faixa_interpretacao.rotulo,
            textoOrientativo: item.resultado.faixa_interpretacao.texto_orientativo,
            calculadoEm: item.resultado.calculado_em.toISOString(),
          }
        : null,
    })),
    publicacoes: publicacoes.map((item) => ({
      versaoId: item.versao_id,
      operacao: item.operacao,
      ocorridoEm: item.ocorrido_em.toISOString(),
    })),
  }
}

export async function solicitarExclusao(usuarioId: number): Promise<PedidoPublico> {
  const existente = await prisma.pedido_privacidade.findFirst({
    where: { usuario_id: usuarioId, tipo: 'exclusao', estado: 'concluido' },
    orderBy: { criado_em: 'desc' },
  })
  if (existente) return publico(existente)

  const agora = new Date()
  const senhaHash = await gerarHashSenha(randomBytes(32).toString('hex'))
  try {
    const pedido = await prisma.$transaction(async (transacao) => {
      const criado = await transacao.pedido_privacidade.create({
        data: {
          protocolo: randomBytes(16).toString('hex'),
          usuario_id: usuarioId,
          tipo: 'exclusao',
          estado: 'concluido',
          prazo_em: agora,
          concluido_em: agora,
          resultado: RESULTADO_EXCLUSAO,
        },
      })
      await transacao.usuario.update({
        where: { id: usuarioId },
        data: { nome: 'Conta anonimizada', email: `anonimizado-${usuarioId}@conta.invalid`, senha_hash: senhaHash, foto: null, foto_atualizada_em: null },
      })
      await transacao.recuperacao_acesso.deleteMany({ where: { usuario_id: usuarioId } })
      await transacao.sessao.deleteMany({ where: { usuario_id: usuarioId } })
      return criado
    })
    return publico(pedido)
  } catch (erro) {
    if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002') {
      const repetido = await ultimo(usuarioId, 'exclusao')
      if (repetido) return publico(repetido)
    }
    throw erro
  }
}

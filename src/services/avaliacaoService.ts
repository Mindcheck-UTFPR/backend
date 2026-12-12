import type { Prisma } from '@prisma/client'
import { prisma } from '../config/prisma.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'
import type { EnviarAvaliacaoEntrada, SalvarRascunhoAvaliacaoEntrada } from '../validators/avaliacaoValidator.js'
import { calcularDimensoes, incluirDimensoes, apresentarDimensoes, type DimensaoGravada } from './dimensaoService.js'
import { calcularPontuacao } from './pontuacaoService.js'
import { disponibilidade } from './reaplicacaoService.js'

import { emitirComprovanteVersao, lerComprovanteVersao } from '../utils/tokens.js'

const versaoPublicada = {
  where: { ativa: true, publicada_em: { not: null } },
  include: {
    pergunta: {
      orderBy: { ordem: 'asc' as const },
      include: { opcao_pergunta: { orderBy: { ordem: 'asc' as const } } },
    },
    faixa_interpretacao: { orderBy: { minimo: 'asc' as const } },
    dimensao: { include: { faixa_dimensao: true } },
  },
}

async function carregarPublicado(questionarioId: number, versaoId?: number, cliente: Prisma.TransactionClient = prisma) {
  const filtro = versaoId === undefined ? versaoPublicada.where : { id: versaoId, publicada_em: { not: null } }
  const registro = await cliente.questionario.findFirst({
    where: {
      id: questionarioId,
      ativo: true,
      questionario_versao: { some: filtro },
    },
    include: { questionario_versao: { ...versaoPublicada, where: filtro } },
  })
  const versao = registro?.questionario_versao[0]
  if (!registro || !versao) {
    throw new ErroAplicacao(404, 'QUESTIONARIO_NAO_ENCONTRADO', 'Questionário não encontrado.')
  }
  return { questionario: registro, versao }
}

async function ultimaConclusaoEm(usuarioId: number, questionarioId: number, cliente: Prisma.TransactionClient = prisma) {
  const ultima = await cliente.avaliacao.findFirst({
    where: {
      usuario_id: usuarioId,
      concluida_em: { not: null },
      questionario_versao: { questionario_id: questionarioId },
    },
    orderBy: { concluida_em: 'desc' },
    select: { concluida_em: true },
  })
  return ultima?.concluida_em ?? null
}

function apresentarPerguntas(versao: Pick<Awaited<ReturnType<typeof carregarPublicado>>['versao'], 'pergunta'>) {
  return versao.pergunta.map((pergunta) => ({
    id: pergunta.id,
    texto: pergunta.texto,
    tipo: pergunta.tipo,
    ordem: pergunta.ordem,
    obrigatoria: pergunta.obrigatoria,
    opcoes: pergunta.opcao_pergunta.map((opcao) => ({
      id: opcao.id,
      texto: opcao.texto,
      ordem: opcao.ordem,
    })),
  }))
}

function falhasDeResposta(
  versao: {
    pergunta: { id: number; tipo: string; obrigatoria: boolean; opcao_pergunta: { id: number }[] }[]
  },
  respostas: EnviarAvaliacaoEntrada['respostas'],
  exigirCompleta: boolean,
) {
  const porPergunta = new Map(respostas.map((resposta) => [resposta.perguntaId, resposta]))
  const falhas: { campo: string; mensagem: string }[] = []
  const idsDaVersao = new Set(versao.pergunta.map((pergunta) => pergunta.id))

  for (const pergunta of versao.pergunta) {
    const resposta = porPergunta.get(pergunta.id)
    const fechada = pergunta.tipo !== 'aberta'
    const campo = `perguntas.${pergunta.id}`
    if (!resposta) {
      if (exigirCompleta && (fechada || pergunta.obrigatoria)) {
        falhas.push({ campo, mensagem: 'Falta a resposta desta pergunta.' })
      }
      continue
    }
    if (fechada && !('opcaoId' in resposta)) {
      falhas.push({ campo, mensagem: 'Pergunta fechada precisa de uma alternativa.' })
      continue
    }
    if (!fechada && 'opcaoId' in resposta) {
      falhas.push({ campo, mensagem: 'Pergunta aberta não usa alternativa.' })
      continue
    }
    if ('opcaoId' in resposta) {
      const opcao = pergunta.opcao_pergunta.find((item) => item.id === resposta.opcaoId)
      if (!opcao) {
        falhas.push({ campo, mensagem: 'A alternativa não pertence à pergunta.' })
      }
    }
  }

  for (const resposta of respostas) {
    if (!idsDaVersao.has(resposta.perguntaId)) {
      falhas.push({ campo: 'respostas', mensagem: 'A pergunta não pertence a esta versão.' })
    }
  }

  return falhas
}

function exigirPrazo(periodoDias: number, ultima: Date | null) {
  const prazo = disponibilidade(ultima, periodoDias)
  if (!prazo.podeResponder) {
    throw new ErroAplicacao(409, 'REAPLICACAO_INDISPONIVEL', 'Ainda não dá para responder este questionário de novo.', [
      { campo: 'disponivelEm', mensagem: prazo.disponivelEm ?? '' },
    ])
  }
}

export async function listarParaResponder(usuarioId: number) {
  const registros = await prisma.questionario.findMany({
    where: {
      ativo: true,
      questionario_versao: { some: { ativa: true, publicada_em: { not: null } } },
    },
    orderBy: { ordem: 'asc' },
    select: {
      id: true,
      nome: true,
      descricao: true,
      ordem: true,
      questionario_versao: {
        where: { ativa: true, publicada_em: { not: null } },
        select: { id: true, versao: true, periodo_reaplicacao_dias: true, _count: { select: { pergunta: true } } },
      },
    },
  })

  const ids = registros.map((registro) => registro.id)
  const avaliacoes = ids.length === 0
    ? []
    : await prisma.avaliacao.findMany({
      where: { usuario_id: usuarioId, questionario_versao: { questionario_id: { in: ids } } },
      orderBy: { criado_em: 'desc' },
      select: {
        id: true,
        concluida_em: true,
        questionario_versao: { select: { questionario_id: true } },
      },
    })
  const conclusaoPorQuestionario = new Map<number, Date>()
  const rascunhoPorQuestionario = new Map<number, number>()
  for (const item of avaliacoes) {
    const questionarioId = item.questionario_versao.questionario_id
    if (item.concluida_em && !conclusaoPorQuestionario.has(questionarioId)) {
      conclusaoPorQuestionario.set(questionarioId, item.concluida_em)
    }
    if (!item.concluida_em && !rascunhoPorQuestionario.has(questionarioId)) {
      rascunhoPorQuestionario.set(questionarioId, item.id)
    }
  }
  const rascunhos = rascunhoPorQuestionario.size === 0 ? [] : await prisma.avaliacao.findMany({
    where: { id: { in: [...rascunhoPorQuestionario.values()] }, usuario_id: usuarioId, concluida_em: null },
    select: {
      id: true,
      _count: { select: { resposta: true } },
      questionario_versao: { select: { _count: { select: { pergunta: true } } } },
    },
  })
  const progressoPorRascunho = new Map(rascunhos.map(item => [item.id, {
    respondidas: item._count.resposta,
    total: item.questionario_versao._count.pergunta,
  }]))

  return registros.flatMap((registro) => {
    const versao = registro.questionario_versao[0]
    if (!versao) return []
    const rascunhoId = rascunhoPorQuestionario.get(registro.id) ?? null
    const prazo = disponibilidade(conclusaoPorQuestionario.get(registro.id) ?? null, versao.periodo_reaplicacao_dias)
    return [{
      id: registro.id,
      nome: registro.nome,
      descricao: registro.descricao,
      ordem: registro.ordem,
      versao: {
        id: versao.id,
        versao: versao.versao,
        periodoReaplicacaoDias: versao.periodo_reaplicacao_dias,
        totalPerguntas: versao._count.pergunta,
      },
      podeResponder: prazo.podeResponder || rascunhoId !== null,
      disponivelEm: prazo.disponivelEm,
      rascunhoId,
      progresso: rascunhoId === null ? null : progressoPorRascunho.get(rascunhoId) ?? null,
    }]
  })
}

export async function detalharParaResponder(usuarioId: number, questionarioId: number) {
  const { questionario, versao } = await carregarPublicado(questionarioId)
  const prazo = disponibilidade(await ultimaConclusaoEm(usuarioId, questionarioId), versao.periodo_reaplicacao_dias)
  const rascunho = await prisma.avaliacao.findFirst({
    where: { usuario_id: usuarioId, questionario_versao: { questionario_id: questionarioId }, concluida_em: null },
    orderBy: { criado_em: 'desc' },
    include: includeAvaliacao,
  })
  return {
    id: questionario.id,
    nome: questionario.nome,
    descricao: questionario.descricao,
    comprovanteVersao: await emitirComprovanteVersao(usuarioId, questionarioId, versao.id),
    versao: {
      id: versao.id,
      versao: versao.versao,
      periodoReaplicacaoDias: versao.periodo_reaplicacao_dias,
      perguntas: apresentarPerguntas(versao),
    },
    podeResponder: prazo.podeResponder || rascunho !== null,
    disponivelEm: prazo.disponivelEm,
    rascunho: rascunho ? {
      ...apresentarAvaliacao(rascunho),
      versao: {
        id: rascunho.versao_id,
        numero: rascunho.questionario_versao.versao,
        perguntas: apresentarPerguntas(rascunho.questionario_versao),
      },
    } : null,
  }
}

function apresentarAvaliacao(registro: {
  id: number
  versao_id: number
  revisao?: number
  concluida_em?: Date | null
  criado_em: Date
  questionario_versao: { questionario_id: number }
  resposta: {
    pergunta_id: number
    opcao_id: number | null
    texto: string | null
    pergunta: { ordem: number }
    opcao_pergunta: { texto: string } | null
  }[]
  resultado: {
    resultado_dimensao?: DimensaoGravada[]
    pontuacao: number
    faixa_interpretacao: { codigo: string; rotulo: string; texto_orientativo: string }
  } | null
}) {
  return {
    id: registro.id,
    questionarioId: registro.questionario_versao.questionario_id,
    versaoId: registro.versao_id,
    revisao: registro.revisao ?? 1,
    concluidaEm: registro.concluida_em ? registro.concluida_em.toISOString() : null,
    criadoEm: registro.criado_em.toISOString(),
    respostas: [...registro.resposta]
      .sort((a, b) => a.pergunta.ordem - b.pergunta.ordem)
      .map((resposta) => ({
        perguntaId: resposta.pergunta_id,
        opcaoId: resposta.opcao_id,
        textoOpcao: resposta.opcao_pergunta?.texto ?? null,
        texto: resposta.texto,
      })),
    resultado: registro.resultado
      ? {
        pontuacao: registro.resultado.pontuacao,
        ...(registro.resultado.resultado_dimensao?.length ? { dimensoes: apresentarDimensoes(registro.resultado.resultado_dimensao) } : {}),
        faixa: {
          codigo: registro.resultado.faixa_interpretacao.codigo,
          rotulo: registro.resultado.faixa_interpretacao.rotulo,
          textoOrientativo: registro.resultado.faixa_interpretacao.texto_orientativo,
        },
      }
      : null,
  }
}

export async function enviarAvaliacao(usuarioId: number, questionarioId: number, entrada: EnviarAvaliacaoEntrada) {
  let versaoId: number | undefined
  if (entrada.comprovanteVersao !== undefined) {
    try {
      versaoId = await lerComprovanteVersao(entrada.comprovanteVersao, usuarioId, questionarioId)
    } catch {
      throw new ErroAplicacao(400, 'ENTRADA_INVALIDA', 'Comprovante de versão inválido.')
    }
  }
  const { versao } = await carregarPublicado(questionarioId, versaoId)
  const rascunhoAberto = await prisma.avaliacao.findFirst({
    where: { usuario_id: usuarioId, versao_id: versao.id, concluida_em: null },
    select: { id: true },
  })
  if (rascunhoAberto) {
    throw new ErroAplicacao(409, 'RASCUNHO_ABERTO', 'Há um rascunho em andamento. Continue por ele para concluir.')
  }
  exigirPrazo(versao.periodo_reaplicacao_dias, await ultimaConclusaoEm(usuarioId, questionarioId))

  const falhas = falhasDeResposta(versao, entrada.respostas, true)
  if (falhas.length > 0) {
    throw new ErroAplicacao(400, 'RESPOSTA_INVALIDA', 'A resposta está incompleta.', falhas)
  }

  const calculo = calcularPontuacao(
    versao.pergunta.map((pergunta) => ({
      id: pergunta.id,
      tipo: pergunta.tipo,
      opcoes: pergunta.opcao_pergunta.map((opcao) => ({ id: opcao.id, valor_numerico: opcao.valor_numerico })),
    })),
    entrada.respostas.map((resposta) => ({
      perguntaId: resposta.perguntaId,
      opcaoId: 'opcaoId' in resposta ? resposta.opcaoId : null,
    })),
    versao.faixa_interpretacao,
  )

  const dimensoes = calcularDimensoes(versao.pergunta, entrada.respostas.map(r => ({ perguntaId: r.perguntaId, opcaoId: 'opcaoId' in r ? r.opcaoId : null })), versao.dimensao ?? [])
  const criada = await prisma.$transaction(async (transacao) => {
    await transacao.$queryRaw`SELECT id FROM usuario WHERE id = ${usuarioId} FOR UPDATE`
    const aberto = await transacao.avaliacao.findFirst({
      where: { usuario_id: usuarioId, questionario_versao: { questionario_id: questionarioId }, concluida_em: null },
      select: { id: true },
    })
    if (aberto) throw new ErroAplicacao(409, 'RASCUNHO_ABERTO', 'Há um rascunho em andamento. Continue por ele para concluir.')
    const ultima = await transacao.avaliacao.findFirst({
      where: {
        usuario_id: usuarioId,
        concluida_em: { not: null },
        questionario_versao: { questionario_id: questionarioId },
      },
      orderBy: { concluida_em: 'desc' },
      select: { concluida_em: true },
    })
    exigirPrazo(versao.periodo_reaplicacao_dias, ultima?.concluida_em ?? null)

    return transacao.avaliacao.create({
      data: {
        usuario_id: usuarioId,
        versao_id: versao.id,
        concluida_em: new Date(),
        resposta: {
          create: entrada.respostas.map((resposta) => ({
            pergunta_id: resposta.perguntaId,
            opcao_id: 'opcaoId' in resposta ? resposta.opcaoId : null,
            texto: 'texto' in resposta ? resposta.texto : null,
          })),
        },
        resultado: {
          create: { pontuacao: calculo.pontuacao, faixa_id: calculo.faixa.id, ...relacaoDimensoes(dimensoes) },
        },
      },
      include: {
        questionario_versao: { select: { questionario_id: true } },
        resposta: {
          include: {
            pergunta: { select: { ordem: true } },
            opcao_pergunta: { select: { texto: true } },
          },
        },
        resultado: { include: { faixa_interpretacao: true, resultado_dimensao: incluirDimensoes } },
      },
    })
  })

  const apresentada = apresentarAvaliacao(criada)
  if (!apresentada.resultado) {
    throw new ErroAplicacao(500, 'RESULTADO_INDISPONIVEL', 'Não foi possível calcular o resultado desta versão.')
  }
  return apresentada
}

export async function listarHistorico(
  usuarioId: number,
  filtros: { questionarioId?: number; limite?: number; pagina?: number } = {},
) {
  const limite = filtros.limite ?? 20
  const pagina = filtros.pagina ?? 1
  const registros = await prisma.avaliacao.findMany({
    where: {
      usuario_id: usuarioId,
      concluida_em: { not: null },
      resultado: { isNot: null },
      ...(filtros.questionarioId
        ? { questionario_versao: { questionario_id: filtros.questionarioId } }
        : {}),
    },
    orderBy: [{ concluida_em: 'desc' }, { id: 'desc' }],
    skip: (pagina - 1) * limite,
    take: limite + 1,
    select: {
      id: true,
      versao_id: true,
      concluida_em: true,
      questionario_versao: {
        select: {
          versao: true,
          questionario_id: true,
          questionario: { select: { nome: true } },
        },
      },
      resultado: {
        select: {
          pontuacao: true,
          resultado_dimensao: incluirDimensoes,
          faixa_interpretacao: { select: { codigo: true, rotulo: true, texto_orientativo: true } },
        },
      },
    },
  })

  const avaliacoes = registros.slice(0, limite).flatMap((registro) => {
    if (!registro.concluida_em || !registro.resultado) return []
    return [{
      id: registro.id,
      questionarioId: registro.questionario_versao.questionario_id,
      questionarioNome: registro.questionario_versao.questionario.nome,
      versaoId: registro.versao_id,
      versao: registro.questionario_versao.versao,
      concluidaEm: registro.concluida_em.toISOString(),
      resultado: {
        pontuacao: registro.resultado.pontuacao,
        ...(registro.resultado.resultado_dimensao?.length ? { dimensoes: apresentarDimensoes(registro.resultado.resultado_dimensao) } : {}),
        faixa: {
          codigo: registro.resultado.faixa_interpretacao.codigo,
          rotulo: registro.resultado.faixa_interpretacao.rotulo,
          textoOrientativo: registro.resultado.faixa_interpretacao.texto_orientativo,
        },
      },
    }]
  })

  return { avaliacoes, temProxima: registros.length > limite }
}

export async function resultadoAtual(usuarioId: number, questionarioId: number) {
  const { avaliacoes } = await listarHistorico(usuarioId, { questionarioId, limite: 1 })
  const atual = avaliacoes[0]
  if (!atual) {
    throw new ErroAplicacao(404, 'RESULTADO_NAO_ENCONTRADO', 'Ainda não há resultado para este questionário.')
  }
  return {
    ...atual,
    aviso: 'Este resultado é orientativo e não é um diagnóstico.',
  }
}

export async function consultarAvaliacao(usuarioId: number, avaliacaoId: number) {
  const registro = await prisma.avaliacao.findFirst({
    where: { id: avaliacaoId, usuario_id: usuarioId }, include: includeAvaliacao,
  })
  if (!registro) throw new ErroAplicacao(404, 'AVALIACAO_NAO_ENCONTRADA', 'Avaliação não encontrada.')
  const avaliacao = apresentarAvaliacao(registro)
  const perguntas = registro.questionario_versao.pergunta
  const dimensaoPorCodigo = new Map(registro.questionario_versao.dimensao?.map(dimensao => [dimensao.codigo, dimensao.id]))
  return {
    ...avaliacao,
    ...(avaliacao.resultado && perguntas ? {
      resultado: {
        ...avaliacao.resultado,
        escala: escalaPontuacao(perguntas),
        ...(avaliacao.resultado.dimensoes ? {
          dimensoes: avaliacao.resultado.dimensoes.map(dimensao => ({
            ...dimensao,
            escala: escalaPontuacao(perguntas.filter(pergunta => pergunta.dimensao_id === dimensaoPorCodigo.get(dimensao.codigo))),
          })),
        } : {}),
      },
    } : {}),
    questionarioNome: registro.questionario_versao.questionario?.nome,
    versao: registro.questionario_versao.pergunta ? {
      id: registro.versao_id,
      numero: registro.questionario_versao.versao,
      perguntas: apresentarPerguntas(registro.questionario_versao),
    } : undefined,
  }
}

function escalaPontuacao(perguntas: { opcao_pergunta: { valor_numerico: number }[] }[]) {
  let minimo = 0
  let maximo = 0
  for (const pergunta of perguntas) {
    const pesos = pergunta.opcao_pergunta.map(opcao => opcao.valor_numerico)
    if (pesos.length === 0) continue
    minimo += Math.min(...pesos)
    maximo += Math.max(...pesos)
  }
  return { minimo, maximo }
}

const includeAvaliacao = {
  questionario_versao: {
    select: {
      questionario_id: true,
      versao: true,
      questionario: { select: { nome: true } },
      periodo_reaplicacao_dias: true,
      pergunta: {
        orderBy: { ordem: 'asc' as const },
        include: { opcao_pergunta: { orderBy: { ordem: 'asc' as const } } },
      },
      faixa_interpretacao: { orderBy: { minimo: 'asc' as const } },
      dimensao: { include: { faixa_dimensao: true } },
    },
  },
  resposta: {
    include: {
      pergunta: { select: { ordem: true } },
      opcao_pergunta: { select: { texto: true } },
    },
  },
  resultado: { include: { faixa_interpretacao: true, resultado_dimensao: incluirDimensoes } },
} as const

function dadosResposta(respostas: EnviarAvaliacaoEntrada['respostas']) {
  return respostas.map((resposta) => ({
    pergunta_id: resposta.perguntaId,
    opcao_id: 'opcaoId' in resposta ? resposta.opcaoId : null,
    texto: 'texto' in resposta ? resposta.texto : null,
  }))
}

async function carregarDoUsuario(usuarioId: number, avaliacaoId: number) {
  const registro = await prisma.avaliacao.findFirst({
    where: { id: avaliacaoId, usuario_id: usuarioId },
    include: includeAvaliacao,
  })
  if (!registro) {
    throw new ErroAplicacao(404, 'AVALIACAO_NAO_ENCONTRADA', 'Avaliação não encontrada.')
  }
  return registro
}

export async function abrirRascunho(usuarioId: number, questionarioId: number) {
  return prisma.$transaction(async (transacao) => {
    // Mesma trava da conclusão/envio direto: um rascunho por instrumento, inclusive entre versões.
    await transacao.$queryRaw`SELECT id FROM usuario WHERE id = ${usuarioId} FOR UPDATE`
    const { versao } = await carregarPublicado(questionarioId, undefined, transacao)
    const existente = await transacao.avaliacao.findFirst({
      where: { usuario_id: usuarioId, questionario_versao: { questionario_id: questionarioId }, concluida_em: null },
      orderBy: [{ criado_em: 'desc' }, { id: 'desc' }],
      include: includeAvaliacao,
    })
    if (existente) return { avaliacao: apresentarAvaliacao(existente), criada: false }
    exigirPrazo(versao.periodo_reaplicacao_dias, await ultimaConclusaoEm(usuarioId, questionarioId, transacao))
    const criada = await transacao.avaliacao.create({
      data: { usuario_id: usuarioId, versao_id: versao.id }, include: includeAvaliacao,
    })
    return { avaliacao: apresentarAvaliacao(criada), criada: true }
  })
}

export async function salvarRascunho(usuarioId: number, avaliacaoId: number, entrada: SalvarRascunhoAvaliacaoEntrada) {
  const registro = await carregarDoUsuario(usuarioId, avaliacaoId)
  if (registro.concluida_em) {
    throw new ErroAplicacao(409, 'AVALIACAO_CONCLUIDA', 'A avaliação já foi concluída.')
  }
  if (registro.revisao !== entrada.revisao) {
    throw new ErroAplicacao(409, 'CONFLITO_AVALIACAO', 'O rascunho foi atualizado em outro envio. Recarregue para continuar.')
  }

  const falhas = falhasDeResposta(registro.questionario_versao, entrada.respostas, false)
  if (falhas.length > 0) {
    throw new ErroAplicacao(400, 'RESPOSTA_INVALIDA', 'A resposta está incompleta.', falhas)
  }

  const gravada = await prisma.$transaction(async (transacao) => {
    await transacao.$queryRaw`SELECT id FROM usuario WHERE id = ${usuarioId} FOR UPDATE`
    const atual = await transacao.avaliacao.findFirst({ where: { id: avaliacaoId, usuario_id: usuarioId }, include: includeAvaliacao })
    if (!atual) throw new ErroAplicacao(404, 'AVALIACAO_NAO_ENCONTRADA', 'Avaliação não encontrada.')
    if (atual.concluida_em) throw new ErroAplicacao(409, 'AVALIACAO_CONCLUIDA', 'A avaliação já foi concluída.')
    if (atual.revisao !== entrada.revisao) throw new ErroAplicacao(409, 'CONFLITO_AVALIACAO', 'O rascunho foi atualizado em outro envio. Recarregue para continuar.')
    await transacao.resposta.deleteMany({ where: { avaliacao_id: avaliacaoId } })
    if (entrada.respostas.length > 0) {
      await transacao.resposta.createMany({
        data: dadosResposta(entrada.respostas).map((resposta) => ({ ...resposta, avaliacao_id: avaliacaoId })),
      })
    }
    const atualizada = await transacao.avaliacao.updateMany({
      where: { id: avaliacaoId, usuario_id: usuarioId, revisao: entrada.revisao, concluida_em: null },
      data: { revisao: { increment: 1 } },
    })
    if (atualizada.count === 0) {
      throw new ErroAplicacao(409, 'CONFLITO_AVALIACAO', 'O rascunho foi atualizado em outro envio. Recarregue para continuar.')
    }
    return transacao.avaliacao.findFirstOrThrow({
      where: { id: avaliacaoId },
      include: includeAvaliacao,
    })
  })

  return apresentarAvaliacao(gravada)
}

export async function concluirAvaliacao(usuarioId: number, avaliacaoId: number, revisao: number) {
  const registro = await carregarDoUsuario(usuarioId, avaliacaoId)
  if (registro.concluida_em && registro.resultado) {
    return apresentarAvaliacao(registro)
  }
  if (registro.revisao !== revisao) {
    throw new ErroAplicacao(409, 'CONFLITO_AVALIACAO', 'O rascunho foi atualizado em outro envio. Recarregue para continuar.')
  }

  const respostas = registro.resposta.map((resposta) => (
    resposta.opcao_id !== null
      ? { perguntaId: resposta.pergunta_id, opcaoId: resposta.opcao_id }
      : { perguntaId: resposta.pergunta_id, texto: resposta.texto ?? '' }
  ))
  const falhas = falhasDeResposta(registro.questionario_versao, respostas, true)
  if (falhas.length > 0) {
    throw new ErroAplicacao(400, 'RESPOSTA_INVALIDA', 'A resposta está incompleta.', falhas)
  }

  const calculo = calcularPontuacao(
    registro.questionario_versao.pergunta.map((pergunta) => ({
      id: pergunta.id,
      tipo: pergunta.tipo,
      opcoes: pergunta.opcao_pergunta.map((opcao) => ({ id: opcao.id, valor_numerico: opcao.valor_numerico })),
    })),
    respostas.map((resposta) => ({
      perguntaId: resposta.perguntaId,
      opcaoId: 'opcaoId' in resposta && typeof resposta.opcaoId === 'number' ? resposta.opcaoId : null,
    })),
    registro.questionario_versao.faixa_interpretacao,
  )

  const dimensoes = calcularDimensoes(registro.questionario_versao.pergunta, respostas.map(r => ({ perguntaId: r.perguntaId, opcaoId: 'opcaoId' in r && typeof r.opcaoId === 'number' ? r.opcaoId : null })), registro.questionario_versao.dimensao ?? [])
  const concluida = await prisma.$transaction(async (transacao) => {
    await transacao.$queryRaw`SELECT id FROM usuario WHERE id = ${usuarioId} FOR UPDATE`
    const atual = await transacao.avaliacao.findFirst({
      where: { id: avaliacaoId, usuario_id: usuarioId }, include: includeAvaliacao,
    })
    if (atual?.concluida_em && atual.resultado) return atual
    const ultima = await transacao.avaliacao.findFirst({
      where: { usuario_id: usuarioId, concluida_em: { not: null }, questionario_versao: { questionario_id: registro.questionario_versao.questionario_id } },
      orderBy: { concluida_em: 'desc' }, select: { concluida_em: true },
    })
    exigirPrazo(registro.questionario_versao.periodo_reaplicacao_dias, ultima?.concluida_em ?? null)
    const atualizada = await transacao.avaliacao.updateMany({
      where: { id: avaliacaoId, usuario_id: usuarioId, revisao, concluida_em: null },
      data: { revisao: { increment: 1 }, concluida_em: new Date() },
    })
    if (atualizada.count === 0) {
      const atual = await transacao.avaliacao.findFirst({
        where: { id: avaliacaoId, usuario_id: usuarioId },
        include: includeAvaliacao,
      })
      if (atual?.concluida_em && atual.resultado) return atual
      throw new ErroAplicacao(409, 'CONFLITO_AVALIACAO', 'O rascunho foi atualizado em outro envio. Recarregue para continuar.')
    }
    await transacao.resultado.create({
      data: { avaliacao_id: avaliacaoId, pontuacao: calculo.pontuacao, faixa_id: calculo.faixa.id, ...relacaoDimensoes(dimensoes) },
    })
    return transacao.avaliacao.findFirstOrThrow({
      where: { id: avaliacaoId },
      include: includeAvaliacao,
    })
  })

  const apresentada = apresentarAvaliacao(concluida)
  if (!apresentada.resultado) {
    throw new ErroAplicacao(500, 'RESULTADO_INDISPONIVEL', 'Não foi possível calcular o resultado desta versão.')
  }
  return apresentada
}

function relacaoDimensoes(itens: ReturnType<typeof calcularDimensoes>) {
  return itens.length ? { resultado_dimensao: { create: itens.map(d => ({ dimensao_id: d.dimensao_id, faixa_id: d.faixa.id, pontuacao: d.pontuacao })) } } : {}
}

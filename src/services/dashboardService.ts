import type { humor_nivel } from '@prisma/client'
import { prisma } from '../config/prisma.js'
import { dataStringParaDateBanco, dateBancoParaDataString } from '../utils/dataBrasil.js'
import type { PeriodoResolvido } from '../validators/dashboardValidator.js'

export interface PontoHumor {
  data: string
  humor: humor_nivel
  intensidade: number | null
}

export interface PontoSono {
  data: string
  horas: number
  abaixoMinimo: boolean
}

export interface MarcoQuestionario {
  etapa: 'inicio' | 'meio' | 'fim'
  data: string
  pontuacao: number
  faixaCodigo: string
  faixaRotulo: string
  versao: string
}

export interface EvolucaoQuestionarioItem {
  questionarioId: number
  questionarioNome: string
  marcos: MarcoQuestionario[]
}

export interface PrimeiroRegistroResumo {
  data: string
  humor: humor_nivel
  sonoHoras: number | null
  estudou: boolean | null
  atividadeFisica: boolean | null
}

export interface ResumoDashboardResposta {
  periodo: PeriodoResolvido
  resumo: {
    diasRegistrados: number
    humorPredominante: humor_nivel | null
    mediaIntensidade: number | null
    mediaSonoHoras: number | null
  }
  serieHumor: PontoHumor[]
  serieSono: PontoSono[]
  fatores: {
    sonoHoras: {
      media: number | null
      registros: number
    }
    estudou: {
      diasSim: number
      diasNao: number
      totalDiasPeriodo: number
    }
    atividadeFisica: {
      diasSim: number
      diasNao: number
      totalDiasPeriodo: number
    }
    relacoes: {
      media: number | null
      registros: number
    }
  }
  evolucaoQuestionarios: EvolucaoQuestionarioItem[]
  primeiroRegistro: PrimeiroRegistroResumo | null
}

function arredondarDuasCasas(valor: number): number {
  return Math.round(valor * 100) / 100
}

function calcularHumorPredominante(
  registros: Array<{ data: string; humor: humor_nivel }>,
): humor_nivel | null {
  if (registros.length === 0) return null

  const contagem = new Map<humor_nivel, { total: number; ultimaData: string }>()
  for (const item of registros) {
    const atual = contagem.get(item.humor)
    contagem.set(item.humor, {
      total: (atual?.total ?? 0) + 1,
      ultimaData: item.data,
    })
  }

  let vencedor: humor_nivel | null = null
  let maiorTotal = -1
  let maisRecente = ''

  for (const [humor, info] of contagem.entries()) {
    if (info.total > maiorTotal || (info.total === maiorTotal && info.ultimaData > maisRecente)) {
      vencedor = humor
      maiorTotal = info.total
      maisRecente = info.ultimaData
    }
  }

  return vencedor
}

function selecionarMarcos<T>(itens: T[]): Array<{ etapa: 'inicio' | 'meio' | 'fim'; item: T }> {
  if (itens.length === 0) return []
  if (itens.length === 1) return [{ etapa: 'inicio', item: itens[0] }]
  if (itens.length === 2) {
    return [
      { etapa: 'inicio', item: itens[0] },
      { etapa: 'fim', item: itens[1] },
    ]
  }
  const indiceMeio = Math.floor((itens.length - 1) / 2)
  return [
    { etapa: 'inicio', item: itens[0] },
    { etapa: 'meio', item: itens[indiceMeio] },
    { etapa: 'fim', item: itens[itens.length - 1] },
  ]
}

function fimDoDiaUtcParaBrasilia(dataIso: string): Date {
  // 23:59:59.999 em America/Sao_Paulo (-03:00) equivale a 02:59:59.999Z do dia seguinte
  const base = new Date(`${dataIso}T00:00:00.000-03:00`)
  return new Date(base.getTime() + 86_400_000 - 1)
}

function inicioDoDiaUtcParaBrasilia(dataIso: string): Date {
  return new Date(`${dataIso}T00:00:00.000-03:00`)
}

function formatarTimestampEmBrasilia(data: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(data)
}

export async function consultarResumoDashboard(
  usuarioId: number,
  periodo: PeriodoResolvido,
): Promise<ResumoDashboardResposta> {
  const dataInicioBanco = dataStringParaDateBanco(periodo.dataInicio)
  const dataFimBanco = dataStringParaDateBanco(periodo.dataFim)

  const [checkins, avaliacoes] = await Promise.all([
    prisma.checkin_diario.findMany({
      where: {
        usuario_id: usuarioId,
        data: {
          gte: dataInicioBanco,
          lte: dataFimBanco,
        },
      },
      orderBy: { data: 'asc' },
    }),
    prisma.avaliacao.findMany({
      where: {
        usuario_id: usuarioId,
        concluida_em: {
          not: null,
          gte: inicioDoDiaUtcParaBrasilia(periodo.dataInicio),
          lte: fimDoDiaUtcParaBrasilia(periodo.dataFim),
        },
        resultado: { isNot: null },
      },
      include: {
        resultado: {
          include: {
            faixa_interpretacao: true,
          },
        },
        questionario_versao: {
          include: {
            questionario: true,
          },
        },
      },
      orderBy: [{ concluida_em: 'asc' }, { id: 'asc' }],
    }),
  ])

  const serieHumor: PontoHumor[] = []
  const serieSono: PontoSono[] = []

  let somaIntensidade = 0
  let qtdIntensidade = 0

  let somaSono = 0
  let qtdSono = 0

  let estudouSim = 0
  let estudouNao = 0

  let atividadeSim = 0
  let atividadeNao = 0

  let somaRelacoes = 0
  let qtdRelacoes = 0

  for (const registro of checkins) {
    const dataIso = dateBancoParaDataString(registro.data)
    serieHumor.push({
      data: dataIso,
      humor: registro.humor,
      intensidade: registro.intensidade,
    })

    if (registro.intensidade !== null) {
      somaIntensidade += registro.intensidade
      qtdIntensidade += 1
    }

    if (registro.sono_horas !== null) {
      const horas = Number(registro.sono_horas)
      somaSono += horas
      qtdSono += 1
      serieSono.push({
        data: dataIso,
        horas,
        abaixoMinimo: horas < 6,
      })
    }

    if (registro.estudou === true) estudouSim += 1
    else if (registro.estudou === false) estudouNao += 1

    if (registro.atividade_fisica === true) atividadeSim += 1
    else if (registro.atividade_fisica === false) atividadeNao += 1

    if (registro.relacoes !== null) {
      somaRelacoes += registro.relacoes
      qtdRelacoes += 1
    }
  }

  const agrupadoPorQuestionario = new Map<
    number,
    {
      questionarioId: number
      questionarioNome: string
      ordem: number
      entradas: Array<{
        data: string
        pontuacao: number
        faixaCodigo: string
        faixaRotulo: string
        versao: string
      }>
    }
  >()

  for (const av of avaliacoes) {
    if (!av.resultado || !av.concluida_em) continue
    const q = av.questionario_versao.questionario
    const atual = agrupadoPorQuestionario.get(q.id) ?? {
      questionarioId: q.id,
      questionarioNome: q.nome,
      ordem: q.ordem,
      entradas: [],
    }

    atual.entradas.push({
      data: formatarTimestampEmBrasilia(av.concluida_em),
      pontuacao: av.resultado.pontuacao,
      faixaCodigo: av.resultado.faixa_interpretacao.codigo,
      faixaRotulo: av.resultado.faixa_interpretacao.rotulo,
      versao: av.questionario_versao.versao,
    })

    agrupadoPorQuestionario.set(q.id, atual)
  }

  const evolucaoQuestionarios: EvolucaoQuestionarioItem[] = Array.from(agrupadoPorQuestionario.values())
    .sort((a, b) => a.ordem - b.ordem || a.questionarioId - b.questionarioId)
    .map((grupo) => ({
      questionarioId: grupo.questionarioId,
      questionarioNome: grupo.questionarioNome,
      marcos: selecionarMarcos(grupo.entradas).map(({ etapa, item }) => ({
        etapa,
        data: item.data,
        pontuacao: item.pontuacao,
        faixaCodigo: item.faixaCodigo,
        faixaRotulo: item.faixaRotulo,
        versao: item.versao,
      })),
    }))

  const mediaSonoHoras = qtdSono > 0 ? arredondarDuasCasas(somaSono / qtdSono) : null
  const primeiroRegistro: PrimeiroRegistroResumo | null =
    checkins.length === 1
      ? {
          data: dateBancoParaDataString(checkins[0].data),
          humor: checkins[0].humor,
          sonoHoras: checkins[0].sono_horas !== null ? Number(checkins[0].sono_horas) : null,
          estudou: checkins[0].estudou,
          atividadeFisica: checkins[0].atividade_fisica,
        }
      : null

  return {
    periodo,
    resumo: {
      diasRegistrados: checkins.length,
      humorPredominante: calcularHumorPredominante(serieHumor),
      mediaIntensidade: qtdIntensidade > 0 ? arredondarDuasCasas(somaIntensidade / qtdIntensidade) : null,
      mediaSonoHoras,
    },
    serieHumor,
    serieSono,
    fatores: {
      sonoHoras: {
        media: mediaSonoHoras,
        registros: qtdSono,
      },
      estudou: {
        diasSim: estudouSim,
        diasNao: estudouNao,
        totalDiasPeriodo: periodo.diasTotais,
      },
      atividadeFisica: {
        diasSim: atividadeSim,
        diasNao: atividadeNao,
        totalDiasPeriodo: periodo.diasTotais,
      },
      relacoes: {
        media: qtdRelacoes > 0 ? arredondarDuasCasas(somaRelacoes / qtdRelacoes) : null,
        registros: qtdRelacoes,
      },
    },
    evolucaoQuestionarios,
    primeiroRegistro,
  }
}
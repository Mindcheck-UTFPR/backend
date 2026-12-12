import { prisma } from '../config/prisma.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'
import { dataStringParaDateBanco, hojeEmBrasilia } from '../utils/dataBrasil.js'
import type { HistoricoDashboardQuery, ResumoDashboardQuery } from '../validators/dashboardValidator.js'

type Humor = 'muito_baixo' | 'baixo' | 'neutro' | 'bom' | 'muito_bom'
type Periodo = { mes: string | null; dataInicio: string; dataFim: string; diasTotais: number }
type MarcoQuestionario = {
  data: string
  pontuacao: number
  faixaCodigo: string
  faixaRotulo: string
  versao: string
}

function diasInclusivos(inicio: string, fim: string): number {
  const a = Date.parse(`${inicio}T00:00:00Z`)
  const b = Date.parse(`${fim}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000) + 1
}

function ultimoDia(ano: number, mes: number): string {
  const dia = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

function periodoDoMes(mes: string, hoje: string): Periodo {
  const [ano, numero] = mes.split('-').map(Number)
  const inicio = `${mes}-01`
  const fim = mes === hoje.slice(0, 7) ? hoje : ultimoDia(ano, numero)
  return { mes, dataInicio: inicio, dataFim: fim, diasTotais: diasInclusivos(inicio, fim) }
}

export function resolverPeriodo(query: ResumoDashboardQuery, hoje = hojeEmBrasilia()): Periodo {
  if (!query.mes && !query.dataInicio && !query.dataFim) return periodoDoMes(hoje.slice(0, 7), hoje)
  if (query.mes) {
    if (query.mes > hoje.slice(0, 7)) {
      throw new ErroAplicacao(400, 'ENTRADA_INVALIDA', 'O mês não pode ser futuro.')
    }
    return periodoDoMes(query.mes, hoje)
  }

  const inicio = query.dataInicio ?? ''
  const fim = query.dataFim ?? ''
  if (inicio > fim) throw new ErroAplicacao(400, 'ENTRADA_INVALIDA', 'dataInicio não pode ser maior que dataFim.')
  if (fim > hoje) throw new ErroAplicacao(400, 'ENTRADA_INVALIDA', 'A data final não pode ser futura.')
  const diasTotais = diasInclusivos(inicio, fim)
  if (diasTotais > 365) throw new ErroAplicacao(400, 'ENTRADA_INVALIDA', 'O período não pode passar de 365 dias.')
  return { mes: null, dataInicio: inicio, dataFim: fim, diasTotais }
}

function media(valores: number[]): number | null {
  if (valores.length === 0) return null
  return Math.round((valores.reduce((total, valor) => total + valor, 0) / valores.length) * 100) / 100
}

function humorPredominante(registros: { humor: Humor }[]): Humor | null {
  const contagem = new Map<Humor, number>()
  let escolhido: Humor | null = null
  let maior = 0
  for (const registro of registros) {
    const quantidade = (contagem.get(registro.humor) ?? 0) + 1
    contagem.set(registro.humor, quantidade)
    if (quantidade >= maior) {
      maior = quantidade
      escolhido = registro.humor
    }
  }
  return escolhido
}

function marcos(itens: MarcoQuestionario[]) {
  if (itens.length === 0) return []
  const escolhidos = itens.length === 1
    ? [itens[0]]
    : itens.length === 2
      ? [itens[0], itens[1]]
      : [itens[0], itens[Math.floor((itens.length - 1) / 2)], itens[itens.length - 1]]
  const etapas = escolhidos.length === 1 ? ['inicio'] : escolhidos.length === 2 ? ['inicio', 'fim'] : ['inicio', 'meio', 'fim']
  return escolhidos.map((item, indice) => ({ etapa: etapas[indice], ...item }))
}

export async function resumirDashboard(usuarioId: number, query: ResumoDashboardQuery) {
  const periodo = resolverPeriodo(query)
  const inicioUtc = new Date(`${periodo.dataInicio}T00:00:00.000-03:00`)
  const fimUtc = new Date(`${periodo.dataFim}T23:59:59.999-03:00`)
  const [checkins, avaliacoes] = await Promise.all([
    prisma.checkin_diario.findMany({
      where: {
        usuario_id: usuarioId,
        data: { gte: dataStringParaDateBanco(periodo.dataInicio), lte: dataStringParaDateBanco(periodo.dataFim) },
      },
      select: {
        data: true,
        humor: true,
        intensidade: true,
        sono_horas: true,
        estudou: true,
        atividade_fisica: true,
        relacoes: true,
      },
      orderBy: { data: 'asc' },
    }),
    prisma.avaliacao.findMany({
      where: { usuario_id: usuarioId, concluida_em: { gte: inicioUtc, lte: fimUtc } },
      orderBy: [{ concluida_em: 'asc' }, { id: 'asc' }],
      select: {
        concluida_em: true,
        questionario_versao: { select: { questionario_id: true, versao: true, questionario: { select: { nome: true } } } },
        resultado: { select: { pontuacao: true, faixa_interpretacao: { select: { codigo: true, rotulo: true } } } },
      },
    }),
  ])

  const intensidades = checkins.flatMap((item) => (item.intensidade === null ? [] : [item.intensidade]))
  const sonos = checkins.flatMap((item) => (item.sono_horas === null ? [] : [Number(item.sono_horas)]))
  const relacoes = checkins.flatMap((item) => (item.relacoes === null ? [] : [item.relacoes]))
  const porQuestionario = new Map<number, { questionarioNome: string; itens: MarcoQuestionario[] }>()
  for (const avaliacao of avaliacoes) {
    if (!avaliacao.concluida_em || !avaliacao.resultado) continue
    const id = avaliacao.questionario_versao.questionario_id
    const grupo = porQuestionario.get(id) ?? { questionarioNome: avaliacao.questionario_versao.questionario.nome, itens: [] }
    grupo.itens.push({
      data: hojeEmBrasilia(avaliacao.concluida_em),
      pontuacao: avaliacao.resultado.pontuacao,
      faixaCodigo: avaliacao.resultado.faixa_interpretacao.codigo,
      faixaRotulo: avaliacao.resultado.faixa_interpretacao.rotulo,
      versao: avaliacao.questionario_versao.versao,
    })
    porQuestionario.set(id, grupo)
  }

  const primeiro = checkins.length === 1 ? checkins[0] : null
  return {
    periodo,
    resumo: {
      diasRegistrados: checkins.length,
      humorPredominante: humorPredominante(checkins),
      mediaIntensidade: media(intensidades),
      mediaSonoHoras: media(sonos),
    },
    serieHumor: checkins.map((item) => ({
      data: item.data.toISOString().slice(0, 10),
      humor: item.humor,
      intensidade: item.intensidade,
    })),
    serieSono: checkins.flatMap((item) => {
      if (item.sono_horas === null) return []
      const horas = Number(item.sono_horas)
      return [{ data: item.data.toISOString().slice(0, 10), horas, abaixoMinimo: horas < 6 }]
    }),
    fatores: {
      sonoHoras: { media: media(sonos), registros: sonos.length },
      estudou: {
        diasSim: checkins.filter((item) => item.estudou === true).length,
        diasNao: checkins.filter((item) => item.estudou === false).length,
        totalDiasPeriodo: periodo.diasTotais,
      },
      atividadeFisica: {
        diasSim: checkins.filter((item) => item.atividade_fisica === true).length,
        diasNao: checkins.filter((item) => item.atividade_fisica === false).length,
        totalDiasPeriodo: periodo.diasTotais,
      },
      relacoes: { media: media(relacoes), registros: relacoes.length },
    },
    evolucaoQuestionarios: [...porQuestionario.entries()].map(([questionarioId, grupo]) => ({
      questionarioId,
      questionarioNome: grupo.questionarioNome,
      marcos: marcos(grupo.itens),
    })),
    primeiroRegistro: primeiro
      ? {
        data: primeiro.data.toISOString().slice(0, 10),
        humor: primeiro.humor,
        sonoHoras: primeiro.sono_horas === null ? null : Number(primeiro.sono_horas),
        estudou: primeiro.estudou,
        atividadeFisica: primeiro.atividade_fisica,
      }
      : null,
  }
}

type ItemHistorico =
  | {
      tipo: 'checkin'
      id: number
      data: string
      criadoEm: string
      humor: Humor
      intensidade: number | null
      sonoHoras: number | null
      estudou: boolean | null
      atividadeFisica: boolean | null
      relacoes: number | null
      temEventos: boolean
    }
  | {
      tipo: 'avaliacao'
      id: number
      data: string
      criadoEm: string
      questionarioId: number
      questionarioNome: string
      versao: string
      pontuacao: number
      faixaCodigo: string
      faixaRotulo: string
    }

function compararItensHistorico(a: ItemHistorico, b: ItemHistorico): number {
  if (a.data !== b.data) return b.data.localeCompare(a.data)
  if (a.criadoEm !== b.criadoEm) return b.criadoEm.localeCompare(a.criadoEm)
  if (a.tipo !== b.tipo) return b.tipo.localeCompare(a.tipo)
  return b.id - a.id
}

export async function listarHistoricoDashboard(usuarioId: number, query: HistoricoDashboardQuery) {
  const periodo = resolverPeriodo(query)
  const inicioUtc = new Date(`${periodo.dataInicio}T00:00:00.000-03:00`)
  const fimUtc = new Date(`${periodo.dataFim}T23:59:59.999-03:00`)
  const janelaBusca = query.pagina * query.limite + 1

  const [checkins, avaliacoes] = await Promise.all([
    query.tipo === 'avaliacao'
      ? Promise.resolve([])
      : prisma.checkin_diario.findMany({
          where: {
            usuario_id: usuarioId,
            data: { gte: dataStringParaDateBanco(periodo.dataInicio), lte: dataStringParaDateBanco(periodo.dataFim) },
          },
          orderBy: [{ data: 'desc' }, { criado_em: 'desc' }, { id: 'desc' }],
          take: janelaBusca,
        }),
    query.tipo === 'checkin'
      ? Promise.resolve([])
      : prisma.avaliacao.findMany({
          where: { usuario_id: usuarioId, concluida_em: { gte: inicioUtc, lte: fimUtc }, resultado: { isNot: null } },
          orderBy: [{ concluida_em: 'desc' }, { id: 'desc' }],
          take: janelaBusca,
          select: {
            id: true,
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
                faixa_interpretacao: { select: { codigo: true, rotulo: true } },
              },
            },
          },
        }),
  ])

  const itensCheckin: ItemHistorico[] = checkins.map((item) => ({
    tipo: 'checkin',
    id: item.id,
    data: item.data.toISOString().slice(0, 10),
    criadoEm: item.criado_em.toISOString(),
    humor: item.humor,
    intensidade: item.intensidade,
    sonoHoras: item.sono_horas === null ? null : Number(item.sono_horas),
    estudou: item.estudou,
    atividadeFisica: item.atividade_fisica,
    relacoes: item.relacoes,
    temEventos: Boolean(item.eventos && item.eventos.trim().length > 0),
  }))

  const itensAvaliacao: ItemHistorico[] = avaliacoes.flatMap((item) => {
    if (!item.concluida_em || !item.resultado) return []
    return [
      {
        tipo: 'avaliacao',
        id: item.id,
        data: hojeEmBrasilia(item.concluida_em),
        criadoEm: item.concluida_em.toISOString(),
        questionarioId: item.questionario_versao.questionario_id,
        questionarioNome: item.questionario_versao.questionario.nome,
        versao: item.questionario_versao.versao,
        pontuacao: item.resultado.pontuacao,
        faixaCodigo: item.resultado.faixa_interpretacao.codigo,
        faixaRotulo: item.resultado.faixa_interpretacao.rotulo,
      },
    ]
  })

  const combinados = [...itensCheckin, ...itensAvaliacao].sort(compararItensHistorico)
  const inicioPagina = (query.pagina - 1) * query.limite
  const fatiados = combinados.slice(inicioPagina, inicioPagina + query.limite + 1)
  const temProxima = fatiados.length > query.limite

  return {
    periodo,
    filtro: { tipo: query.tipo },
    paginacao: {
      pagina: query.pagina,
      limite: query.limite,
      temProxima,
      temAnterior: query.pagina > 1,
    },
    itens: fatiados.slice(0, query.limite),
  }
}

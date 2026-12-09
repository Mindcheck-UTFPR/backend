import { PrismaClient, pergunta_tipo } from '@prisma/client'
import { fileURLToPath } from 'node:url'

export interface OpcaoSeed {
  texto: string
  valor_numerico: number
  ordem: number
}

export interface PerguntaSeed {
  texto: string
  tipo: pergunta_tipo
  ordem: number
  obrigatoria: boolean
  opcoes: OpcaoSeed[]
}

export interface FaixaSeed {
  minimo: number
  maximo: number
  codigo: string
  rotulo: string
  texto_orientativo: string
}

export interface QuestionarioSeedDefinicao {
  nome: string
  descricao: string
  ordem: number
  ativo: boolean
  versao: string
  periodo_reaplicacao_dias: number
  perguntas: PerguntaSeed[]
  faixas: FaixaSeed[]
}

const OPCOES_FREQUENCIA_PHQ9: OpcaoSeed[] = [
  { texto: 'Nenhuma vez', valor_numerico: 0, ordem: 1 },
  { texto: 'Vários dias', valor_numerico: 1, ordem: 2 },
  { texto: 'Mais da metade dos dias', valor_numerico: 2, ordem: 3 },
  { texto: 'Quase todos os dias', valor_numerico: 3, ordem: 4 },
]

export const QUESTIONARIO_SEED_PHQ9: QuestionarioSeedDefinicao = {
  nome: 'PHQ-9 — Triagem de Bem-Estar Emocional',
  descricao:
    'Questionário de triagem de domínio público (PHQ-9) sobre a frequência de sinais emocionais nas últimas duas semanas. Os resultados são orientativos e não substituem avaliação profissional.',
  ordem: 1,
  ativo: true,
  versao: '1.0.0',
  periodo_reaplicacao_dias: 14,
  perguntas: [
    {
      ordem: 1,
      tipo: 'escala',
      obrigatoria: true,
      texto: 'Nas últimas duas semanas, com que frequência você teve pouco interesse ou pouco prazer em fazer as coisas?',
      opcoes: OPCOES_FREQUENCIA_PHQ9,
    },
    {
      ordem: 2,
      tipo: 'escala',
      obrigatoria: true,
      texto: 'Nas últimas duas semanas, com que frequência você se sentiu para baixo, deprimido(a) ou sem perspectiva?',
      opcoes: OPCOES_FREQUENCIA_PHQ9,
    },
    {
      ordem: 3,
      tipo: 'escala',
      obrigatoria: true,
      texto: 'Nas últimas duas semanas, com que frequência você teve dificuldade para pegar no sono ou permanecer dormindo, ou dormiu mais do que de costume?',
      opcoes: OPCOES_FREQUENCIA_PHQ9,
    },
    {
      ordem: 4,
      tipo: 'escala',
      obrigatoria: true,
      texto: 'Nas últimas duas semanas, com que frequência você se sentiu cansado(a) ou com pouca energia?',
      opcoes: OPCOES_FREQUENCIA_PHQ9,
    },
    {
      ordem: 5,
      tipo: 'escala',
      obrigatoria: true,
      texto: 'Nas últimas duas semanas, com que frequência você teve falta de apetite ou comeu demais?',
      opcoes: OPCOES_FREQUENCIA_PHQ9,
    },
    {
      ordem: 6,
      tipo: 'escala',
      obrigatoria: true,
      texto: 'Nas últimas duas semanas, com que frequência você se sentiu mal consigo mesmo(a) — ou achou que é um fracasso ou que decepcionou sua família ou você mesmo(a)?',
      opcoes: OPCOES_FREQUENCIA_PHQ9,
    },
    {
      ordem: 7,
      tipo: 'escala',
      obrigatoria: true,
      texto: 'Nas últimas duas semanas, com que frequência você teve dificuldade para se concentrar nas coisas, como ler o jornal ou ver televisão?',
      opcoes: OPCOES_FREQUENCIA_PHQ9,
    },
    {
      ordem: 8,
      tipo: 'escala',
      obrigatoria: true,
      texto: 'Nas últimas duas semanas, com que frequência você teve lentidão para se movimentar ou falar, a ponto das outras pessoas perceberem? Ou o oposto — esteve tão agitado(a) ou irrequieto(a) que você ficava andando de um lado para o outro muito mais do que de costume?',
      opcoes: OPCOES_FREQUENCIA_PHQ9,
    },
    {
      ordem: 9,
      tipo: 'escala',
      obrigatoria: true,
      texto: 'Nas últimas duas semanas, com que frequência você pensou em se ferir de alguma maneira ou que seria melhor estar morto(a)?',
      opcoes: OPCOES_FREQUENCIA_PHQ9,
    },
  ],
  faixas: [
    {
      minimo: 0,
      maximo: 4,
      codigo: 'MINIMO',
      rotulo: 'Sinais mínimos',
      texto_orientativo:
        'Sua pontuação indica poucos sinais emocionais nas últimas duas semanas. Continue acompanhando sua rotina de sono, estudos e autocuidado no check-in diário. Este resultado não possui caráter diagnóstico.',
    },
    {
      minimo: 5,
      maximo: 9,
      codigo: 'LEVE',
      rotulo: 'Sinais leves',
      texto_orientativo:
        'Sua pontuação sugere sinais leves de desgaste emocional. Observe sua rotina de descanso e atividades de apoio e refaça o acompanhamento após o período indicado. Este resultado não possui caráter diagnóstico.',
    },
    {
      minimo: 10,
      maximo: 14,
      codigo: 'MODERADO',
      rotulo: 'Sinais moderados',
      texto_orientativo:
        'Sua pontuação indica sinais moderados que merecem atenção. Considere conversar com o serviço de acolhimento estudantil da sua instituição ou com um profissional de saúde. Este resultado não possui caráter diagnóstico.',
    },
    {
      minimo: 15,
      maximo: 19,
      codigo: 'MODERADAMENTE_GRAVE',
      rotulo: 'Sinais moderadamente acentuados',
      texto_orientativo:
        'Sua pontuação aponta sinais emocionais importantes nas últimas duas semanas. Recomenda-se buscar orientação junto ao atendimento psicossocial da universidade ou a um profissional de saúde. Este resultado não possui caráter diagnóstico.',
    },
    {
      minimo: 20,
      maximo: 27,
      codigo: 'GRAVE',
      rotulo: 'Sinais acentuados',
      texto_orientativo:
        'Sua pontuação indica sinais emocionais elevados. Procure apoio profissional ou o serviço de saúde e acolhimento da sua instituição o quanto antes. Em caso de urgência emocional, ligue 188 (CVV). Este resultado não possui caráter diagnóstico.',
    },
  ],
}

export function validarAmbienteSeed(nodeEnv = process.env.NODE_ENV, argumentos = process.argv.slice(2)): void {
  if (nodeEnv === 'production' && !argumentos.includes('--force')) {
    throw new Error('Execução de seed bloqueada em NODE_ENV=production. Use --force apenas se realmente necessário.')
  }
}

export async function executarSeedQuestionarios(
  prisma: PrismaClient,
  definicao: QuestionarioSeedDefinicao = QUESTIONARIO_SEED_PHQ9,
): Promise<{ questionarioId: number; versaoId: number; criado: boolean }> {
  return prisma.$transaction(async (tx) => {
    const questionario = await tx.questionario.upsert({
      where: { nome: definicao.nome },
      update: {
        descricao: definicao.descricao,
        ordem: definicao.ordem,
        ativo: definicao.ativo,
      },
      create: {
        nome: definicao.nome,
        descricao: definicao.descricao,
        ordem: definicao.ordem,
        ativo: definicao.ativo,
      },
    })

    const versaoExistente = await tx.questionario_versao.findUnique({
      where: {
        questionario_id_versao: {
          questionario_id: questionario.id,
          versao: definicao.versao,
        },
      },
    })

    if (versaoExistente) {
      return {
        questionarioId: questionario.id,
        versaoId: versaoExistente.id,
        criado: false,
      }
    }

    await tx.questionario_versao.updateMany({
      where: { questionario_id: questionario.id, ativa: true },
      data: { ativa: false },
    })

    const versaoCriada = await tx.questionario_versao.create({
      data: {
        questionario_id: questionario.id,
        versao: definicao.versao,
        ativa: true,
        periodo_reaplicacao_dias: definicao.periodo_reaplicacao_dias,
        publicada_em: new Date(),
        pergunta: {
          create: definicao.perguntas.map((pergunta) => ({
            texto: pergunta.texto,
            tipo: pergunta.tipo,
            ordem: pergunta.ordem,
            obrigatoria: pergunta.obrigatoria,
            opcao_pergunta: {
              create: pergunta.opcoes.map((opcao) => ({
                texto: opcao.texto,
                valor_numerico: opcao.valor_numerico,
                ordem: opcao.ordem,
              })),
            },
          })),
        },
        faixa_interpretacao: {
          create: definicao.faixas.map((faixa) => ({
            minimo: faixa.minimo,
            maximo: faixa.maximo,
            codigo: faixa.codigo,
            rotulo: faixa.rotulo,
            texto_orientativo: faixa.texto_orientativo,
          })),
        },
      },
    })

    return {
      questionarioId: questionario.id,
      versaoId: versaoCriada.id,
      criado: true,
    }
  })
}

async function principal(): Promise<void> {
  validarAmbienteSeed()
  const prisma = new PrismaClient()
  try {
    const resultado = await executarSeedQuestionarios(prisma)
    console.info(
      `Seed concluído: questionarioId=${resultado.questionarioId}, versaoId=${resultado.versaoId}, criado=${resultado.criado}`,
    )
  } finally {
    await prisma.$disconnect()
  }
}

const caminhoAtual = fileURLToPath(import.meta.url)
if (process.argv[1] === caminhoAtual) {
  principal().catch((erro) => {
    console.error('Falha ao executar seed de questionários:', erro instanceof Error ? erro.message : erro)
    process.exit(1)
  })
}

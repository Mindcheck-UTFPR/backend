import { readFileSync } from 'node:fs'
import PDFDocument from 'pdfkit'
import { prisma } from '../config/prisma.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'

type Faixa = { rotulo: string; texto_orientativo: string }
type Subresultado = { pontuacao: number; faixa: Faixa }
type DadosRelatorio = Subresultado & {
  questionario: string
  versao: string
  concluidaEm: Date
  dimensoes: (Subresultado & { nome: string })[]
}

// Fonte Inter (SIL OFL 1.1), incluída no PDF: o leitor não precisa ter fontes instaladas.
const fonteNormal = readFileSync(new URL(import.meta.resolve('@fontsource/inter/files/inter-latin-400-normal.woff')))
const fonteNegrito = readFileSync(new URL(import.meta.resolve('@fontsource/inter/files/inter-latin-700-normal.woff')))

const formatoData = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
})

export function gerarPdfAvaliacao(dados: DadosRelatorio): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 52, right: 55, bottom: 55, left: 55 },
      info: { Title: 'Relatório de avaliação | Mindcheck', Author: 'Mindcheck' },
      lang: 'pt-BR',
    })
    const partes: Buffer[] = []
    doc.on('data', (parte: Buffer) => partes.push(parte))
    doc.once('end', () => resolve(Buffer.concat(partes)))
    doc.once('error', reject)

    const texto = (valor: string, tamanho = 11, destaque = false) => {
      doc.font(destaque ? 'Inter-Negrito' : 'Inter-Normal')
        .fontSize(tamanho)
        .fillColor(destaque ? '#123B36' : '#1F2937')
        .text(valor.normalize('NFC'), { lineGap: 3 })
    }
    try {
      doc.registerFont('Inter-Normal', fonteNormal).registerFont('Inter-Negrito', fonteNegrito)
      texto('MINDCHECK', 12, true)
      doc.moveDown(0.5)
      texto('Relatório de avaliação', 23, true)
      doc.moveDown()
      texto(dados.questionario, 16, true)
      texto(`Versão do questionário: ${dados.versao}`)
      texto(`Concluída em: ${formatoData.format(dados.concluidaEm)} (horário de Brasília)`)
      doc.moveDown()
      texto('Este resultado é orientativo e não é um diagnóstico. Não substitui avaliação profissional.')
      doc.moveDown()
      texto('Resultado geral', 15, true)
      texto(`Pontuação: ${dados.pontuacao}`)
      texto(`Faixa: ${dados.faixa.rotulo}`, 11, true)
      texto(dados.faixa.texto_orientativo)
      if (dados.dimensoes.length) {
        doc.moveDown()
        texto('Resultados por dimensão', 15, true)
        for (const item of dados.dimensoes) {
          doc.moveDown(0.55)
          texto(item.nome, 12, true)
          texto(`Pontuação: ${item.pontuacao}`)
          texto(`Faixa: ${item.faixa.rotulo}`, 11, true)
          texto(item.faixa.texto_orientativo)
        }
      }
      doc.end()
    } catch (erro) {
      doc.destroy()
      reject(erro)
    }
  })
}

export async function baixarRelatorioAvaliacao(usuarioId: number, avaliacaoId: number): Promise<Buffer> {
  const avaliacao = await prisma.avaliacao.findFirst({
    where: {
      id: avaliacaoId,
      usuario_id: usuarioId,
      concluida_em: { not: null },
      resultado: { isNot: null },
    },
    select: {
      concluida_em: true,
      questionario_versao: {
        select: { versao: true, questionario: { select: { nome: true } } },
      },
      resultado: {
        select: {
          pontuacao: true,
          faixa_interpretacao: { select: { rotulo: true, texto_orientativo: true } },
          resultado_dimensao: {
            orderBy: { dimensao: { ordem: 'asc' } },
            select: {
              pontuacao: true,
              dimensao: { select: { nome: true } },
              faixa_dimensao: { select: { rotulo: true, texto_orientativo: true } },
            },
          },
        },
      },
    },
  })
  if (!avaliacao?.concluida_em || !avaliacao.resultado) {
    throw new ErroAplicacao(404, 'RELATORIO_NAO_ENCONTRADO', 'Não há relatório para esta avaliação.')
  }
  return gerarPdfAvaliacao({
    questionario: avaliacao.questionario_versao.questionario.nome,
    versao: avaliacao.questionario_versao.versao,
    concluidaEm: avaliacao.concluida_em,
    pontuacao: avaliacao.resultado.pontuacao,
    faixa: avaliacao.resultado.faixa_interpretacao,
    dimensoes: avaliacao.resultado.resultado_dimensao.map((item) => ({
      nome: item.dimensao.nome,
      pontuacao: item.pontuacao,
      faixa: item.faixa_dimensao,
    })),
  })
}

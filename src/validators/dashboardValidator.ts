import { z } from 'zod'
import { dataIsoValida } from '../utils/dataBrasil.js'

const data = z.string().refine(dataIsoValida, 'Informe uma data válida no formato YYYY-MM-DD.')

function validarCombinacaoPeriodo(
  query: { mes?: string; dataInicio?: string; dataFim?: string },
  contexto: z.RefinementCtx,
) {
  if (query.mes && (query.dataInicio || query.dataFim)) {
    contexto.addIssue({ code: 'custom', path: ['mes'], message: 'Não combine o mês com dataInicio ou dataFim.' })
  }
  if (Boolean(query.dataInicio) !== Boolean(query.dataFim)) {
    contexto.addIssue({ code: 'custom', path: ['dataInicio'], message: 'Informe dataInicio e dataFim juntos.' })
  }
}

export const resumoDashboardQuerySchema = z
  .strictObject(
    {
      mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Informe o mês no formato YYYY-MM.').optional(),
      dataInicio: data.optional(),
      dataFim: data.optional(),
    },
    { error: 'Parâmetro de consulta não permitido.' },
  )
  .superRefine(validarCombinacaoPeriodo)

const inteiroPositivo = (campo: string, minimo: number, maximo: number) =>
  z.preprocess(
    (valor) => (typeof valor === 'string' && /^\d+$/.test(valor) ? Number(valor) : valor),
    z
      .number({ error: `Informe ${campo} como número inteiro.` })
      .int(`Informe ${campo} como número inteiro.`)
      .min(minimo, `${campo} deve ser no mínimo ${minimo}.`)
      .max(maximo, `${campo} deve ser no máximo ${maximo}.`),
  )

export const historicoDashboardQuerySchema = z
  .strictObject(
    {
      pagina: inteiroPositivo('pagina', 1, 10_000).default(1),
      limite: inteiroPositivo('limite', 1, 100).default(20),
      tipo: z.enum(['todos', 'checkin', 'avaliacao'], { error: 'Tipo de registro inválido.' }).default('todos'),
      mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Informe o mês no formato YYYY-MM.').optional(),
      dataInicio: data.optional(),
      dataFim: data.optional(),
    },
    { error: 'Parâmetro de consulta não permitido.' },
  )
  .superRefine(validarCombinacaoPeriodo)

export type ResumoDashboardQuery = z.infer<typeof resumoDashboardQuerySchema>
export type HistoricoDashboardQuery = z.infer<typeof historicoDashboardQuerySchema>
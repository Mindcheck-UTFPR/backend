import { z } from 'zod'
import { dataIsoValida } from '../utils/dataBrasil.js'

const data = z.string().refine(dataIsoValida, 'Informe uma data válida no formato YYYY-MM-DD.')

export const resumoDashboardQuerySchema = z
  .strictObject(
    {
      mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Informe o mês no formato YYYY-MM.').optional(),
      dataInicio: data.optional(),
      dataFim: data.optional(),
    },
    { error: 'Parâmetro de consulta não permitido.' },
  )
  .superRefine((query, contexto) => {
    if (query.mes && (query.dataInicio || query.dataFim)) {
      contexto.addIssue({ code: 'custom', path: ['mes'], message: 'Não combine o mês com dataInicio ou dataFim.' })
    }
    if (Boolean(query.dataInicio) !== Boolean(query.dataFim)) {
      contexto.addIssue({ code: 'custom', path: ['dataInicio'], message: 'Informe dataInicio e dataFim juntos.' })
    }
  })

export type ResumoDashboardQuery = z.infer<typeof resumoDashboardQuerySchema>

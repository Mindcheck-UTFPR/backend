import { z } from 'zod'
import { dataIsoValida, hojeEmBrasilia } from '../utils/dataBrasil.js'

const dataStringSchema = z
  .string({ message: 'Data obrigatória.' })
  .refine(dataIsoValida, { message: 'Data deve estar no formato YYYY-MM-DD válido.' })

const mesStringSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Mês deve estar no formato YYYY-MM válido.' })

export interface PeriodoResolvido {
  mes: string | null
  dataInicio: string
  dataFim: string
  diasTotais: number
}

function diasEntreInclusivo(inicioIso: string, fimIso: string): number {
  const [anoI, mesI, diaI] = inicioIso.split('-').map(Number)
  const [anoF, mesF, diaF] = fimIso.split('-').map(Number)
  const utcInicio = Date.UTC(anoI, mesI - 1, diaI)
  const utcFim = Date.UTC(anoF, mesF - 1, diaF)
  return Math.floor((utcFim - utcInicio) / 86_400_000) + 1
}

function ultimoDiaDoMes(ano: number, mes: number): string {
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(ultimo).padStart(2, '0')}`
}

export const consultarResumoDashboardQuerySchema = z
  .object({
    mes: mesStringSchema.optional(),
    dataInicio: dataStringSchema.optional(),
    dataFim: dataStringSchema.optional(),
  })
  .strict()
  .superRefine((dados, ctx) => {
    const hoje = hojeEmBrasilia()
    const mesAtual = hoje.slice(0, 7)

    if (dados.mes !== undefined && (dados.dataInicio !== undefined || dados.dataFim !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mes'],
        message: 'Não é permitido combinar mes com dataInicio ou dataFim.',
      })
      return
    }

    if ((dados.dataInicio !== undefined) !== (dados.dataFim !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [dados.dataInicio === undefined ? 'dataInicio' : 'dataFim'],
        message: 'Informe dataInicio e dataFim juntos.',
      })
      return
    }

    if (dados.mes !== undefined) {
      if (dados.mes > mesAtual) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['mes'],
          message: 'O mês não pode ser futuro.',
        })
      }
      return
    }

    if (dados.dataInicio !== undefined && dados.dataFim !== undefined) {
      if (dados.dataInicio > dados.dataFim) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dataInicio'],
          message: 'dataInicio deve ser menor ou igual a dataFim.',
        })
        return
      }

      if (dados.dataFim > hoje) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dataFim'],
          message: 'dataFim não pode ser futura.',
        })
        return
      }

      if (diasEntreInclusivo(dados.dataInicio, dados.dataFim) > 365) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dataFim'],
          message: 'O período máximo permitido é de 365 dias.',
        })
      }
    }
  })
  .transform((dados): PeriodoResolvido => {
    const hoje = hojeEmBrasilia()
    const mesAtual = hoje.slice(0, 7)

    if (dados.dataInicio !== undefined && dados.dataFim !== undefined) {
      return {
        mes: null,
        dataInicio: dados.dataInicio,
        dataFim: dados.dataFim,
        diasTotais: diasEntreInclusivo(dados.dataInicio, dados.dataFim),
      }
    }

    const mesAlvo = dados.mes ?? mesAtual
    const [ano, mes] = mesAlvo.split('-').map(Number)
    const dataInicio = `${mesAlvo}-01`
    const fimMes = ultimoDiaDoMes(ano, mes)
    const dataFim = mesAlvo === mesAtual && hoje < fimMes ? hoje : fimMes

    return {
      mes: mesAlvo,
      dataInicio,
      dataFim,
      diasTotais: diasEntreInclusivo(dataInicio, dataFim),
    }
  })
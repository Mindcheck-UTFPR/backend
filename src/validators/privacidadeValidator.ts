import { z } from 'zod'

export const confirmarExclusaoSchema = z.strictObject({
  confirmar: z.literal(true, { error: 'Confirme a solicitação para continuar.' }),
})

export const protocoloParamSchema = z.object({
  protocolo: z.string().trim().regex(/^[a-f0-9]{32}$/, 'Informe o protocolo da cópia.'),
})

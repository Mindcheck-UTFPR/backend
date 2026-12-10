import { z } from 'zod'

const email = z
  .string({ error: 'Informe o e-mail.' })
  .trim()
  .toLowerCase()
  .max(255, 'O e-mail deve ter no máximo 255 caracteres.')
  .pipe(z.email('Informe um e-mail válido.'))

export const solicitarRecuperacaoSchema = z.strictObject(
  { email },
  { error: 'Campo não permitido na requisição.' },
)

export const confirmarRecuperacaoSchema = z.strictObject(
  {
    token: z.string({ error: 'Informe o link de recuperação.' }).trim().min(20).max(200),
    senha: z
      .string({ error: 'Informe a senha.' })
      .min(8, 'A senha deve ter no mínimo 8 caracteres.')
      .max(128, 'A senha deve ter no máximo 128 caracteres.'),
  },
  { error: 'Campo não permitido na requisição.' },
)

export type SolicitarRecuperacaoEntrada = z.infer<typeof solicitarRecuperacaoSchema>
export type ConfirmarRecuperacaoEntrada = z.infer<typeof confirmarRecuperacaoSchema>

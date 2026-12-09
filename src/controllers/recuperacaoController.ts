import type { NextFunction, Request, Response } from 'express'
import { confirmarRecuperacao, solicitarRecuperacao } from '../services/recuperacaoService.js'
import { entradaInvalidaResponder } from '../utils/erro.js'
import { confirmarRecuperacaoSchema, solicitarRecuperacaoSchema } from '../validators/recuperacaoValidator.js'

export class RecuperacaoController {
  solicitar = async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    try {
      const entrada = solicitarRecuperacaoSchema.safeParse(request.body)
      if (!entrada.success) {
        entradaInvalidaResponder(response, entrada.error)
        return
      }
      response.status(200).json(await solicitarRecuperacao(entrada.data.email))
    } catch (erro) {
      next(erro)
    }
  }

  confirmar = async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    try {
      const entrada = confirmarRecuperacaoSchema.safeParse(request.body)
      if (!entrada.success) {
        entradaInvalidaResponder(response, entrada.error)
        return
      }
      await confirmarRecuperacao(entrada.data.token, entrada.data.senha)
      response.status(204).send()
    } catch (erro) {
      next(erro)
    }
  }
}

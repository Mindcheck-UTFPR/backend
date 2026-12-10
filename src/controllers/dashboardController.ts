import type { NextFunction, Response } from 'express'
import type { RequisicaoAutenticada } from '../middlewares/autenticacaoMiddleware.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'
import { consultarResumoDashboard } from '../services/dashboardService.js'
import { entradaInvalidaResponder } from '../utils/erro.js'
import { consultarResumoDashboardQuerySchema } from '../validators/dashboardValidator.js'

export class DashboardController {
  resumo = async (
    request: RequisicaoAutenticada,
    response: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!request.usuario) {
        throw new ErroAplicacao(401, 'SESSAO_INVALIDA', 'Entre para continuar.')
      }

      const query = consultarResumoDashboardQuerySchema.safeParse(request.query)
      if (!query.success) {
        entradaInvalidaResponder(response, query.error)
        return
      }

      const resumo = await consultarResumoDashboard(request.usuario.id, query.data)
      response.status(200).json(resumo)
    } catch (erro) {
      next(erro)
    }
  }
}
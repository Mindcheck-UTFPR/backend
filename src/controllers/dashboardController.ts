import type { NextFunction, Response } from 'express'
import type { RequisicaoAutenticada } from '../middlewares/autenticacaoMiddleware.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'
import { resumirDashboard } from '../services/dashboardService.js'
import { entradaInvalidaResponder } from '../utils/erro.js'
import { resumoDashboardQuerySchema } from '../validators/dashboardValidator.js'

export class DashboardController {
  resumo = async (request: RequisicaoAutenticada, response: Response, next: NextFunction): Promise<void> => {
    try {
      if (!request.usuario) throw new ErroAplicacao(401, 'SESSAO_INVALIDA', 'Entre para continuar.')
      const consulta = resumoDashboardQuerySchema.safeParse(request.query)
      if (!consulta.success) {
        entradaInvalidaResponder(response, consulta.error)
        return
      }
      response.json(await resumirDashboard(request.usuario.id, consulta.data))
    } catch (erro) {
      next(erro)
    }
  }
}

import type { NextFunction, Response } from 'express'
import type { RequisicaoAutenticada } from '../middlewares/autenticacaoMiddleware.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'
import { baixarExportacao, consultarPrivacidade, solicitarExclusao, solicitarExportacao } from '../services/privacidadeService.js'
import { entradaInvalidaResponder } from '../utils/erro.js'
import { confirmarExclusaoSchema, protocoloParamSchema } from '../validators/privacidadeValidator.js'

function usuarioId(request: RequisicaoAutenticada): number {
  if (!request.usuario) throw new ErroAplicacao(401, 'SESSAO_INVALIDA', 'Entre para continuar.')
  return request.usuario.id
}

export class PrivacidadeController {
  consultar = async (request: RequisicaoAutenticada, response: Response, next: NextFunction): Promise<void> => {
    try {
      response.json(await consultarPrivacidade(usuarioId(request)))
    } catch (erro) {
      next(erro)
    }
  }

  exportar = async (request: RequisicaoAutenticada, response: Response, next: NextFunction): Promise<void> => {
    try {
      response.json(await solicitarExportacao(usuarioId(request)))
    } catch (erro) {
      next(erro)
    }
  }

  baixar = async (request: RequisicaoAutenticada, response: Response, next: NextFunction): Promise<void> => {
    try {
      const parametro = protocoloParamSchema.safeParse(request.params)
      if (!parametro.success) {
        entradaInvalidaResponder(response, parametro.error)
        return
      }
      response.json(await baixarExportacao(usuarioId(request), parametro.data.protocolo))
    } catch (erro) {
      next(erro)
    }
  }

  excluir = async (request: RequisicaoAutenticada, response: Response, next: NextFunction): Promise<void> => {
    try {
      const entrada = confirmarExclusaoSchema.safeParse(request.body)
      if (!entrada.success) {
        entradaInvalidaResponder(response, entrada.error)
        return
      }
      response.json(await solicitarExclusao(usuarioId(request)))
    } catch (erro) {
      next(erro)
    }
  }
}

import type { NextFunction, Response } from 'express'
import type { RequisicaoAutenticada } from '../middlewares/autenticacaoMiddleware.js'
import { ErroAplicacao } from '../middlewares/errosMiddleware.js'
import { consultarPerfilVisual, removerFotoPerfil, salvarFotoPerfil } from '../services/fotoPerfilService.js'

export class FotoPerfilController {
  consultar = async (req: RequisicaoAutenticada, res: Response, next: NextFunction) => {
    try { if (!req.usuario) throw new ErroAplicacao(401, 'SESSAO_INVALIDA', 'Entre para continuar.'); res.json({ perfil: await consultarPerfilVisual(req.usuario.id) }) } catch (e) { next(e) }
  }
  salvar = async (req: RequisicaoAutenticada, res: Response, next: NextFunction) => {
    try { if (!req.usuario) throw new ErroAplicacao(401, 'SESSAO_INVALIDA', 'Entre para continuar.'); res.json({ perfil: await salvarFotoPerfil(req.usuario.id, req.body, (req.headers['content-type'] ?? '').split(';')[0]) }) } catch (e) { next(e) }
  }
  remover = async (req: RequisicaoAutenticada, res: Response, next: NextFunction) => {
    try { if (!req.usuario) throw new ErroAplicacao(401, 'SESSAO_INVALIDA', 'Entre para continuar.'); res.json({ perfil: await removerFotoPerfil(req.usuario.id) }) } catch (e) { next(e) }
  }
}

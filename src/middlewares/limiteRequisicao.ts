import type { NextFunction, Request, Response } from 'express'

type Balde = { inicio: number; contagem: number }

export function limiteDeRequisicao(opcoes: { maximo: number; janelaMs: number; prefixo?: string; metodo?: string }) {
  const baldes = new Map<string, Balde>()
  return (request: Request, response: Response, next: NextFunction): void => {
    if (!opcoes.prefixo && (request.path === '/health' || request.path === '/health/ready')) {
      next()
      return
    }
    if (opcoes.metodo && request.method !== opcoes.metodo) {
      next()
      return
    }
    if (opcoes.prefixo && !request.originalUrl.startsWith(opcoes.prefixo)) {
      next()
      return
    }
    const agora = Date.now()
    const chave = `${opcoes.prefixo ?? 'api'}:${request.ip || 'desconhecido'}`
    let balde = baldes.get(chave)
    if (!balde || agora - balde.inicio >= opcoes.janelaMs) {
      if (baldes.size > 10_000) baldes.clear()
      balde = { inicio: agora, contagem: 0 }
      baldes.set(chave, balde)
    }
    balde.contagem += 1
    if (balde.contagem <= opcoes.maximo) {
      next()
      return
    }
    const restante = Math.max(1, Math.ceil((balde.inicio + opcoes.janelaMs - agora) / 1000))
    response.setHeader('Retry-After', String(restante))
    response.setHeader('Cache-Control', 'no-store')
    response.status(429).json({
      erro: {
        codigo: 'LIMITE_REQUISICOES',
        mensagem: 'Muitas tentativas. Aguarde um pouco antes de tentar novamente.',
      },
    })
  }
}

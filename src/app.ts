import cors from 'cors'
import express from 'express'
import { env } from './config/env.js'
import { prisma } from './config/prisma.js'
import { ErroAplicacao, errosMiddleware } from './middlewares/errosMiddleware.js'
import { limiteDeRequisicao } from './middlewares/limiteRequisicao.js'
import { protecaoHttp } from './middlewares/protecaoHttp.js'
import oRotas from './routes/rotas.js'

export const app = express()

const emTeste = env.NODE_ENV === 'test'
app.disable('x-powered-by')
app.set('trust proxy', emTeste ? false : 1)
app.use(protecaoHttp)
app.use(cors({
  origin: [env.CORS_ORIGIN, 'https://localhost'],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type'],
  maxAge: 600,
}))
app.use(express.json({ limit: '1mb' }))
app.use(limiteDeRequisicao({ maximo: emTeste ? 10_000 : 120, janelaMs: 60_000 }))
app.use(['/auth/login', '/auth/cadastro', '/auth/recuperacao', '/auth/senha'],
  limiteDeRequisicao({ maximo: emTeste ? 10_000 : 10, janelaMs: 60_000, prefixo: '/auth', metodo: 'POST' }))
app.use(limiteDeRequisicao({ maximo: emTeste ? 10_000 : 30, janelaMs: 60_000, prefixo: '/auth/refresh', metodo: 'POST' }))

app.get('/health', (_request, response) => {
  response.json({ status: 'ok', service: 'mindcheck-backend' })
})

app.get('/health/ready', async (_request, response) => {
  try {
    await prisma.$queryRaw`SELECT 1`
    response.json({ status: 'ready', database: 'connected' })
  } catch {
    response.status(503).json({ status: 'not-ready', database: 'disconnected' })
  }
})

app.use(oRotas)

app.use((_request, _response, next) => {
  next(new ErroAplicacao(404, 'ROTA_NAO_ENCONTRADA', 'Rota não encontrada.'))
})
app.use(errosMiddleware)

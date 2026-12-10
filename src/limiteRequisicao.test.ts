import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { limiteDeRequisicao } from './middlewares/limiteRequisicao.js'

function aplicativo(geral = 2, autenticacao = 1) {
  const app = express()
  app.use(limiteDeRequisicao({ maximo: geral, janelaMs: 60_000 }))
  app.use(limiteDeRequisicao({ maximo: autenticacao, janelaMs: 60_000, prefixo: '/auth', metodo: 'POST' }))
  app.get('/health', (_req, res) => { res.json({ status: 'ok' }) })
  app.get('/auth/config', (_req, res) => { res.status(204).end() })
  app.post('/auth/login', (_req, res) => { res.status(204).end() })
  app.get('/checkins', (_req, res) => { res.status(204).end() })
  return app
}

describe('limite de requisição', () => {
  it('não limita a sonda de saúde', async () => {
    const app = aplicativo()
    expect((await request(app).get('/health')).status).toBe(200)
    expect((await request(app).get('/health')).status).toBe(200)
    expect((await request(app).get('/health')).status).toBe(200)
  })

  it('limita autenticação antes do teto geral e informa a espera', async () => {
    const app = aplicativo(5, 1)
    expect((await request(app).post('/auth/login')).status).toBe(204)
    const bloqueio = await request(app).post('/auth/login')
    expect(bloqueio.status).toBe(429)
    expect(bloqueio.headers['retry-after']).toBeTruthy()
    expect(bloqueio.headers['cache-control']).toBe('no-store')
    expect(bloqueio.body.erro.codigo).toBe('LIMITE_REQUISICOES')
    expect((await request(app).get('/checkins')).status).toBe(204)
  })

  it('consultas de configuração não gastam o limite das tentativas de login', async () => {
    const app = aplicativo(5, 1)
    expect((await request(app).get('/auth/config')).status).toBe(204)
    expect((await request(app).get('/auth/config')).status).toBe(204)
    expect((await request(app).post('/auth/login')).status).toBe(204)
  })

  it('aplica o teto geral nas demais rotas', async () => {
    const app = aplicativo()
    expect((await request(app).get('/checkins')).status).toBe(204)
    expect((await request(app).get('/checkins')).status).toBe(204)
    const bloqueio = await request(app).get('/checkins')
    expect(bloqueio.status).toBe(429)
    expect(bloqueio.body.erro.codigo).toBe('LIMITE_REQUISICOES')
  })
})

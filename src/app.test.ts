import request from 'supertest'
import { describe, expect, it } from 'vitest'
process.env.NODE_ENV ??= 'test'
process.env.PORT ??= '3000'
process.env.CORS_ORIGIN ??= 'http://localhost:5173'
process.env.DATABASE_URL ??= 'postgresql://mindcheck:mindcheck@localhost:5432/mindcheck'
process.env.JWT_SEGREDO ??= 'segredo-de-teste-com-32-caracteres-ok'
process.env.JWT_ACCESS_SEGUNDOS ??= '900'
process.env.REFRESH_DIAS ??= '7'
process.env.TERMOS_VERSAO ??= '1.0'
const { app } = await import('./app.js')
describe('health endpoint', () => { it('reports that the API process is healthy', async () => { const response = await request(app).get('/health'); expect(response.status).toBe(200); expect(response.body).toEqual({ status: 'ok', service: 'mindcheck-backend' }) }) })

it('responde em JSON quando a rota não existe', async () => {
  const response = await request(app).get('/auth/rota-inexistente')
  expect(response.status).toBe(404)
  expect(response.body).toEqual({
    erro: { codigo: 'ROTA_NAO_ENCONTRADA', mensagem: 'Rota não encontrada.' },
  })
})


it('permite a origem do aplicativo Android e rejeita origens não autorizadas', async () => {
  const preflight = (origin: string) => request(app).options('/checkins').set('Origin', origin).set('Access-Control-Request-Method', 'GET').set('Access-Control-Request-Headers', 'authorization')
  const permitido = await preflight('https://localhost')
  expect(permitido.headers['access-control-allow-origin']).toBe('https://localhost')
  expect(permitido.headers['access-control-allow-headers']).toMatch(/Authorization/i)
  expect((await preflight('https://nao-autorizado.example')).headers['access-control-allow-origin']).toBeUndefined()
})

it('envia cabeçalhos de proteção e recusa corpo acima de 1 MB', async () => {
  const saude = await request(app).get('/health')
  expect(saude.headers['x-content-type-options']).toBe('nosniff')
  expect(saude.headers['x-frame-options']).toBe('DENY')
  expect(saude.headers['referrer-policy']).toBe('no-referrer')
  expect(saude.headers['x-powered-by']).toBeUndefined()

  const grande = await request(app).post('/auth/login').set('Content-Type', 'application/json').send(JSON.stringify({ senha: 'a'.repeat(1_100_000) }))
  expect(grande.status).toBe(413)
  expect(grande.body.erro.codigo).toBe('CORPO_MUITO_GRANDE')
})

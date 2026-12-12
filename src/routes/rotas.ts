import { Router, raw } from 'express'
import { AdministracaoController } from '../controllers/administracaoController.js'
import { AvaliacaoController } from '../controllers/avaliacaoController.js'
import { QuestionarioController } from '../controllers/questionarioController.js'
import { CadastroController, LoginController } from '../controllers/autenticacaoController.js'
import { CheckinController } from '../controllers/checkinController.js'
import { DashboardController } from '../controllers/dashboardController.js'
import { PerfilController } from '../controllers/perfilController.js'
import { FotoPerfilController } from '../controllers/fotoPerfilController.js'
import { RecuperacaoController } from '../controllers/recuperacaoController.js'
import { PrivacidadeController } from '../controllers/privacidadeController.js'
import { autenticacaoMiddleware } from '../middlewares/autenticacaoMiddleware.js'
import { autorizacaoAdminMiddleware } from '../middlewares/autorizacaoMiddleware.js'
import { SessaoController } from '../controllers/sessaoController.js'
import { env } from '../config/env.js'

const oCadastroController = new CadastroController()
const oLoginController = new LoginController()

/** Gerenciador de rotas */
const oRotas = Router()

/** Autenticação */
const oRotasAutenticacao = Router()
const sessaoController = new SessaoController()
const perfilController = new PerfilController()
const fotoPerfilController = new FotoPerfilController()
const recuperacaoController = new RecuperacaoController()
oRotasAutenticacao.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
oRotasAutenticacao.get('/config', (_request, response) => { response.json({ termosVersao: env.TERMOS_VERSAO, termosUrl: env.TERMOS_URL }) })
oRotasAutenticacao.post('/cadastro', oCadastroController.handle)
oRotasAutenticacao.post('/login', oLoginController.handle)
oRotasAutenticacao.get('/me', sessaoController.me)
oRotasAutenticacao.get('/me/perfil', autenticacaoMiddleware, fotoPerfilController.consultar)
oRotasAutenticacao.put('/me/foto', autenticacaoMiddleware, raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '2mb', inflate: false }), fotoPerfilController.salvar)
oRotasAutenticacao.delete('/me/foto', autenticacaoMiddleware, fotoPerfilController.remover)
oRotasAutenticacao.patch('/me', perfilController.editar)
oRotasAutenticacao.post('/senha', perfilController.alterarSenha)
oRotasAutenticacao.post('/refresh', sessaoController.refresh)
oRotasAutenticacao.post('/logout', sessaoController.logout)
oRotasAutenticacao.post('/recuperacao', recuperacaoController.solicitar)
oRotasAutenticacao.post('/recuperacao/confirmar', recuperacaoController.confirmar)

/** Rotas sem validação de autenticação */
oRotas.use('/auth', oRotasAutenticacao)

/** Check-in diário */
const oRotasCheckin = Router()
const checkinController = new CheckinController()
oRotasCheckin.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
oRotasCheckin.use(autenticacaoMiddleware)
oRotasCheckin.get('/', checkinController.consultar)
oRotasCheckin.get('/hoje', checkinController.hoje)
oRotasCheckin.get('/:id', checkinController.detalhar)
oRotasCheckin.post('/', checkinController.criar)
oRotasCheckin.patch('/:data', checkinController.editar)

oRotas.use('/checkins', oRotasCheckin)

const oRotasDashboard = Router()
const dashboardController = new DashboardController()
oRotasDashboard.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
oRotasDashboard.use(autenticacaoMiddleware)
oRotasDashboard.get('/resumo', dashboardController.resumo)
oRotasDashboard.get('/historico', dashboardController.historico)
oRotas.use('/dashboard', oRotasDashboard)

/** Painel administrativo */
const oRotasAdmin = Router()
const administracaoController = new AdministracaoController()
const questionarioController = new QuestionarioController()
oRotasAdmin.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
oRotasAdmin.use(autenticacaoMiddleware)
oRotasAdmin.use(autorizacaoAdminMiddleware)
oRotasAdmin.post('/questionarios', questionarioController.criar)
oRotasAdmin.get('/questionarios', questionarioController.listar)
oRotasAdmin.get('/questionarios/:questionarioId', questionarioController.detalhar)
oRotasAdmin.put('/questionarios/:questionarioId/versoes/:versaoId', questionarioController.salvar)
oRotasAdmin.post('/questionarios/:questionarioId/versoes', questionarioController.novaVersao)
oRotasAdmin.post('/questionarios/:questionarioId/versoes/:versaoId/publicar', questionarioController.publicar)
oRotasAdmin.get('/usuarios', administracaoController.usuarios)
oRotasAdmin.get('/auditoria', administracaoController.auditoria)

oRotas.use('/admin', oRotasAdmin)

/** Questionário publicado e envio do aluno */
const oRotasQuestionario = Router()
const avaliacaoController = new AvaliacaoController()
oRotasQuestionario.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
oRotasQuestionario.use(autenticacaoMiddleware)
oRotasQuestionario.get('/', avaliacaoController.catalogo)
oRotasQuestionario.get('/:questionarioId/resultado', avaliacaoController.resultadoAtual)
oRotasQuestionario.get('/:questionarioId', avaliacaoController.estrutura)
oRotasQuestionario.post('/:questionarioId/rascunho', avaliacaoController.abrir)
oRotasQuestionario.post('/:questionarioId/avaliacoes', avaliacaoController.enviar)

const oRotasAvaliacao = Router()
oRotasAvaliacao.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
oRotasAvaliacao.use(autenticacaoMiddleware)
oRotasAvaliacao.get('/', avaliacaoController.historico)
oRotasAvaliacao.get('/:avaliacaoId/relatorio.pdf', avaliacaoController.relatorio)
oRotasAvaliacao.get('/:avaliacaoId', avaliacaoController.consultar)
oRotasAvaliacao.put('/:avaliacaoId', avaliacaoController.salvar)
oRotasAvaliacao.post('/:avaliacaoId/concluir', avaliacaoController.concluir)

oRotas.use('/questionarios', oRotasQuestionario)
oRotas.use('/avaliacoes', oRotasAvaliacao)

const oRotasPrivacidade = Router()
const privacidadeController = new PrivacidadeController()
oRotasPrivacidade.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
oRotasPrivacidade.use(autenticacaoMiddleware)
oRotasPrivacidade.get('/', privacidadeController.consultar)
oRotasPrivacidade.post('/exportacao', privacidadeController.exportar)
oRotasPrivacidade.get('/exportacao/:protocolo', privacidadeController.baixar)
oRotasPrivacidade.post('/exclusao', privacidadeController.excluir)
oRotas.use('/privacidade', oRotasPrivacidade)

export default oRotas

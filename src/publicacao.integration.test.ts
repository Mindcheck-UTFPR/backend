import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'

describe.runIf(process.env.RUN_DB_TESTS === '1')('publicação concorrente com PostgreSQL', () => {
  it('recusa edição que aguardou a publicação e mantém só uma versão ativa', async () => {
    const url = new URL(process.env.DATABASE_URL || '')
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/mindcheck_test') throw new Error('Use somente o banco local mindcheck_test')
    const { prisma } = await import('./config/prisma.js')
    const { criarQuestionario, salvarRascunho, publicarVersao, criarNovaVersao } = await import('./services/questionarioService.js')
    const admin = await prisma.usuario.create({ data: { nome: 'Admin sintético', email: randomUUID()+'@example.test', senha_hash: 'teste', termos_aceitos_em: new Date(), termos_versao: 'fixture', papel: 'admin' } })
    let id = 0
    const entrada = { perguntas: [{ texto: 'Pergunta sintética', tipo: 'escala' as const, ordem: 1, obrigatoria: true, opcoes: [{ texto: 'Alternativa sintética', valorNumerico: 1, ordem: 1 }] }], faixas: [{ minimo: 1, maximo: 1, codigo: 'teste', rotulo: 'Teste', textoOrientativo: 'Não é diagnóstico.' }] }
    try {
      const q = await criarQuestionario({ nome: randomUUID(), descricao: null, ordem: 1, versao: '1', periodoReaplicacaoDias: 1 }); id = q.id
      const v = q.versoes[0].id
      await salvarRascunho(id, v, entrada)
      await publicarVersao(id, v, admin.id)
      await expect(salvarRascunho(id, v, entrada)).rejects.toMatchObject({ codigo: 'VERSAO_IMUTAVEL' })
      const v2 = (await criarNovaVersao(id, { versao: '2' })).versoes.find(item => item.versao === '2')!.id
      const v3 = (await criarNovaVersao(id, { versao: '3' })).versoes.find(item => item.versao === '3')!.id
      await Promise.all([publicarVersao(id, v2, admin.id), publicarVersao(id, v3, admin.id)])
      expect(await prisma.questionario_versao.count({ where: { questionario_id: id, ativa: true } })).toBe(1)
      expect(await prisma.publicacao_questionario.count({ where: { questionario_versao: { questionario_id: id } } })).toBe(3)
    } finally {
      if (id) {
        await prisma.publicacao_questionario.deleteMany({ where: { usuario_id: admin.id } })
        await prisma.questionario.delete({ where: { id } })
      }
      await prisma.usuario.delete({ where: { id: admin.id } })
      await prisma.$disconnect()
    }
  })
})

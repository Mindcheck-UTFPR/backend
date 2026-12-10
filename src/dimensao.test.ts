import { describe, expect, it } from 'vitest'
import { calcularDimensoes, falhasDasDimensoes } from './services/dimensaoService.js'
import { salvarRascunhoSchema } from './validators/questionarioValidator.js'

const perguntas = [
  { id: 1, tipo: 'escala', dimensao_id: 1, opcao_pergunta: [{ id: 10, valor_numerico: -2 }, { id: 11, valor_numerico: 3 }] },
  { id: 2, tipo: 'escolha_unica', dimensao_id: 2, opcao_pergunta: [{ id: 20, valor_numerico: 0 }, { id: 21, valor_numerico: 1 }] },
  { id: 3, tipo: 'aberta', dimensao_id: 1, opcao_pergunta: [] },
]
const dimensoes = [
  { id: 1, codigo: 'a', nome: 'Dimensão sintética A', ordem: 2, faixa_dimensao: [{ id: 1, minimo: -2, maximo: 0, codigo: 'a1', rotulo: 'A1', texto_orientativo: 'Teste' }, { id: 2, minimo: 1, maximo: 3, codigo: 'a2', rotulo: 'A2', texto_orientativo: 'Teste' }] },
  { id: 2, codigo: 'b', nome: 'Dimensão sintética B', ordem: 1, faixa_dimensao: [{ id: 3, minimo: 0, maximo: 1, codigo: 'b1', rotulo: 'B1', texto_orientativo: 'Teste' }] },
]
describe('pontuação por dimensão configurada', () => {
  it.each([{ a: 10, soma: -2, faixa: 'a1' }, { a: 11, soma: 3, faixa: 'a2' }])('preserva limites inclusive negativos: $soma', ({ a, soma, faixa }) => {
    const respostas = [{ perguntaId: 2, opcaoId: 21 }, { perguntaId: 1, opcaoId: a }, { perguntaId: 3, opcaoId: null }]
    const esperado = calcularDimensoes(perguntas, respostas, dimensoes)
    expect(esperado).toMatchObject([{ dimensao_id: 2, pontuacao: 1 }, { dimensao_id: 1, pontuacao: soma, faixa: { codigo: faixa } }])
    expect(calcularDimensoes(perguntas, [...respostas].reverse(), dimensoes)).toEqual(esperado)
    expect(falhasDasDimensoes(perguntas, dimensoes)).toEqual([])
  })
  it('mantém instrumentos legados sem criar dimensões fictícias', () => {
    expect(calcularDimensoes(perguntas, [], [])).toEqual([])
    expect(falhasDasDimensoes(perguntas, [])).toEqual([])
  })
  it('recusa pergunta sem dimensão, dimensão vazia e faixas com lacunas/sobreposição', () => {
    expect(falhasDasDimensoes([{ ...perguntas[0], dimensao_id: null }], dimensoes).map(f => f.campo)).toContain('perguntas')
    const incompleta = [{ ...dimensoes[0], faixa_dimensao: [dimensoes[0].faixa_dimensao[1]] }, dimensoes[1]]
    expect(falhasDasDimensoes(perguntas, incompleta).some(f => f.campo === 'dimensoes.a.faixas')).toBe(true)
    const sobreposta = [{ ...dimensoes[0], faixa_dimensao: [dimensoes[0].faixa_dimensao[0], { ...dimensoes[0].faixa_dimensao[1], minimo: 0 }] }, dimensoes[1]]
    expect(falhasDasDimensoes(perguntas, sobreposta).some(f => f.mensagem.includes('sobrepor'))).toBe(true)
  })
  it('valida referências e códigos duplicados no contrato administrativo', () => {
    const pergunta = { texto: 'Teste', tipo: 'escala', ordem: 1, dimensaoCodigo: 'inexistente', opcoes: [{ texto: 'Teste', valorNumerico: 0, ordem: 1 }] }
    expect(salvarRascunhoSchema.safeParse({ perguntas: [pergunta], faixas: [] }).success).toBe(false)
    const d = { codigo: 'a', nome: 'A', ordem: 1, faixas: [] }
    expect(salvarRascunhoSchema.safeParse({ perguntas: [], faixas: [], dimensoes: [d, d] }).success).toBe(false)
  })
})

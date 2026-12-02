import { describe, expect, it } from 'vitest'
import { calcularPontuacao } from './services/pontuacaoService.js'

// Valores sintéticos, usados apenas para exercitar os intervalos do motor.
const faixas = [
  { id: 1, minimo: 0, maximo: 2, codigo: 'A', rotulo: 'A', texto_orientativo: 'Teste' },
  { id: 2, minimo: 3, maximo: 5, codigo: 'B', rotulo: 'B', texto_orientativo: 'Teste' },
]

const perguntas = [
  { id: 1, tipo: 'escala', opcoes: [
    { id: 10, valor_numerico: 0 }, { id: 11, valor_numerico: 2 },
  ] },
  { id: 2, tipo: 'escala', opcoes: [
    { id: 20, valor_numerico: 0 }, { id: 21, valor_numerico: 3 },
  ] },
]

describe('limites da pontuação geral (MIND-66)', () => {
  it.each([
    { primeira: 10, segunda: 20, soma: 0, faixa: 'A' },
    { primeira: 11, segunda: 20, soma: 2, faixa: 'A' },
    { primeira: 10, segunda: 21, soma: 3, faixa: 'B' },
    { primeira: 11, segunda: 21, soma: 5, faixa: 'B' },
  ])('classifica a soma $soma na faixa $faixa', ({ primeira, segunda, soma, faixa }) => {
    const respostas = [{ perguntaId: 1, opcaoId: primeira }, { perguntaId: 2, opcaoId: segunda }]
    expect(calcularPontuacao(perguntas, respostas, faixas)).toMatchObject({
      pontuacao: soma, faixa: { codigo: faixa },
    })
  })

  it('mantém o resultado ao repetir o cálculo ou inverter a ordem das respostas', () => {
    const respostas = [{ perguntaId: 1, opcaoId: 11 }, { perguntaId: 2, opcaoId: 21 }]
    const esperado = { pontuacao: 5, faixa: faixas[1] }
    expect(calcularPontuacao(perguntas, respostas, faixas)).toEqual(esperado)
    expect(calcularPontuacao(perguntas, respostas, faixas)).toEqual(esperado)
    expect(calcularPontuacao(perguntas, [...respostas].reverse(), faixas)).toEqual(esperado)
  })
})

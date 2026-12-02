import { describe, expect, it } from 'vitest'
import { falhasDePublicacao, type EstruturaPublicacao } from './services/publicacaoQuestionarioService.js'

function estruturaPhq9(): EstruturaPublicacao {
  return {
    periodo_reaplicacao_dias: 14,
    perguntas: Array.from({ length: 9 }, () => ({
      tipo: 'escala',
      opcoes: [0, 1, 2, 3].map((valor) => ({ valor_numerico: valor })),
    })),
    faixas: [
      { minimo: 0, maximo: 4 },
      { minimo: 5, maximo: 9 },
      { minimo: 10, maximo: 14 },
      { minimo: 15, maximo: 19 },
      { minimo: 20, maximo: 27 },
    ],
  }
}

describe('validação da publicação (MIND-59)', () => {
  it('recusa soma que estoura SMALLINT e valida faixa extensa sem laço por ponto', () => {
    const falhas = falhasDePublicacao({
      periodo_reaplicacao_dias: 1,
      perguntas: [{ tipo: 'escala', opcoes: [{ valor_numerico: -32768 }, { valor_numerico: 32767 }] }, { tipo: 'escala', opcoes: [{ valor_numerico: 32767 }] }],
      faixas: [{ minimo: -1, maximo: 65534 }],
    })
    expect(falhas).toContainEqual({ campo: 'faixas', mensagem: 'A soma deve caber no intervalo de -32768 a 32767.' })
  })

  it('recusa lacuna entre faixas mesmo com os limites extremos cobertos', () => {
    expect(falhasDePublicacao({ periodo_reaplicacao_dias: 1, perguntas: [{ tipo: 'escala', opcoes: [{ valor_numerico: 0 }, { valor_numerico: 10 }] }], faixas: [{ minimo: 0, maximo: 4 }, { minimo: 6, maximo: 10 }] })).toHaveLength(1)
  })
  it('aceita a estrutura do PHQ-9', () => {
    expect(falhasDePublicacao(estruturaPhq9())).toEqual([])
  })

  it('recusa versão sem pergunta e sem faixa que cubra a soma', () => {
    const falhas = falhasDePublicacao({
      periodo_reaplicacao_dias: 14,
      perguntas: [],
      faixas: [{ minimo: 1, maximo: 2 }],
    })

    expect(falhas.map((falha) => falha.campo)).toEqual(['perguntas', 'faixas'])
    expect(falhas[1]?.mensagem).toBe('Todo valor possível da soma precisa cair em exatamente uma faixa.')
  })

  it('recusa pergunta aberta com alternativa e pergunta fechada sem alternativa', () => {
    const falhas = falhasDePublicacao({
      periodo_reaplicacao_dias: 14,
      perguntas: [
        { tipo: 'aberta', opcoes: [{ valor_numerico: 0 }] },
        { tipo: 'escolha_unica', opcoes: [] },
      ],
      faixas: [{ minimo: 0, maximo: 0 }],
    })

    expect(falhas.map((falha) => falha.mensagem)).toEqual([
      'Pergunta aberta não possui alternativa.',
      'Pergunta fechada precisa de pelo menos uma alternativa.',
    ])
  })
})

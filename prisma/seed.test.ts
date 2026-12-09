import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import {
  QUESTIONARIO_SEED_PHQ9,
  executarSeedQuestionarios,
  validarAmbienteSeed,
} from './seed.js'
import { falhasDePublicacao } from '../src/services/publicacaoQuestionarioService.js'

describe('Seed de questionário autorizado (MIND-57)', () => {
  it('define estrutura válida e completa compatível com as regras de publicação', () => {
    expect(QUESTIONARIO_SEED_PHQ9.ativo).toBe(true)
    expect(QUESTIONARIO_SEED_PHQ9.periodo_reaplicacao_dias).toBeGreaterThan(0)
    expect(QUESTIONARIO_SEED_PHQ9.perguntas).toHaveLength(9)

    const ordensPerguntas = QUESTIONARIO_SEED_PHQ9.perguntas.map((p) => p.ordem)
    expect(new Set(ordensPerguntas).size).toBe(9)

    for (const pergunta of QUESTIONARIO_SEED_PHQ9.perguntas) {
      expect(pergunta.tipo).toBe('escala')
      expect(pergunta.opcoes).toHaveLength(4)
      expect(pergunta.opcoes.map((o) => o.valor_numerico)).toEqual([0, 1, 2, 3])
      expect(pergunta.opcoes.map((o) => o.ordem)).toEqual([1, 2, 3, 4])
    }

    const falhas = falhasDePublicacao({
      periodo_reaplicacao_dias: QUESTIONARIO_SEED_PHQ9.periodo_reaplicacao_dias,
      perguntas: QUESTIONARIO_SEED_PHQ9.perguntas.map((p) => ({
        tipo: p.tipo,
        opcoes: p.opcoes.map((o) => ({ valor_numerico: o.valor_numerico })),
      })),
      faixas: QUESTIONARIO_SEED_PHQ9.faixas.map((f) => ({
        minimo: f.minimo,
        maximo: f.maximo,
      })),
    })

    expect(falhas).toEqual([])
  })

  it('garante textos orientativos não diagnósticos em todas as faixas', () => {
    expect(QUESTIONARIO_SEED_PHQ9.faixas).toHaveLength(5)
    for (const faixa of QUESTIONARIO_SEED_PHQ9.faixas) {
      expect(faixa.maximo).toBeGreaterThanOrEqual(faixa.minimo)
      expect(faixa.texto_orientativo.toLowerCase()).toContain('não possui caráter diagnóstico')
    }
  })

  it('bloqueia execução acidental em produção mesmo com --force', () => {
    expect(() => validarAmbienteSeed('production', [])).toThrow(/NODE_ENV=production/)
    expect(() => validarAmbienteSeed('production', ['--force'])).toThrow(/NODE_ENV=production/)
    expect(() => validarAmbienteSeed('development', [])).not.toThrow()
  })

  it('é idempotente quando a versão já existe no banco', async () => {
    const tx = {
      questionario: {
        upsert: vi.fn().mockResolvedValue({ id: 10 }),
      },
      questionario_versao: {
        findUnique: vi.fn().mockResolvedValue({ id: 25 }),
        updateMany: vi.fn(),
        create: vi.fn(),
      },
    }

    const prismaMock = {
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient

    const resultado = await executarSeedQuestionarios(prismaMock)

    expect(resultado).toEqual({
      questionarioId: 10,
      versaoId: 25,
      criado: false,
    })
    expect(tx.questionario_versao.create).not.toHaveBeenCalled()
    expect(tx.questionario_versao.updateMany).not.toHaveBeenCalled()
  })

  it('cria questionário, versão publicada, perguntas, opções e faixas na primeira execução', async () => {
    const tx = {
      questionario: {
        upsert: vi.fn().mockResolvedValue({ id: 1 }),
      },
      questionario_versao: {
        findUnique: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn().mockResolvedValue({ id: 2 }),
      },
    }

    const prismaMock = {
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient

    const resultado = await executarSeedQuestionarios(prismaMock)

    expect(resultado).toEqual({
      questionarioId: 1,
      versaoId: 2,
      criado: true,
    })
    expect(tx.questionario_versao.create).toHaveBeenCalledTimes(1)
    const dadosCriados = tx.questionario_versao.create.mock.calls[0]?.[0]?.data
    expect(dadosCriados.ativa).toBe(true)
    expect(dadosCriados.publicada_em).toBeInstanceOf(Date)
    expect(dadosCriados.pergunta.create).toHaveLength(9)
    expect(dadosCriados.faixa_interpretacao.create).toHaveLength(5)
  })
})

import { describe, expect, it } from 'vitest'
import { gerarPdfAvaliacao } from './services/relatorioAvaliacaoService.js'

describe('geração de PDF', () => {
  it('gera páginas adicionais sem truncar orientação longa', async () => {
    const pdf = await gerarPdfAvaliacao({
      questionario: 'Questionário sintético',
      concluidaEm: new Date('2026-12-01T12:00:00Z'),
      versao: '1.0',
      pontuacao: 7,
      faixa: { rotulo: 'Atenção', texto_orientativo: 'Orientação da faixa com acentuação. '.repeat(150) },
      dimensoes: [{ nome: 'Dimensão sintética', pontuacao: 3, faixa: { rotulo: 'Atenção', texto_orientativo: 'Este é um exemplo.' } }],
    })
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1)
    expect(pdf.toString('latin1')).toMatch(/\/FontFile[23]\b/)
    expect(pdf.subarray(-6).toString()).toBe('%%EOF\n')
  })
})

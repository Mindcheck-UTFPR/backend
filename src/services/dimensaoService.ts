import { calcularPontuacao } from './pontuacaoService.js'
import { falhasDePublicacao, type EstruturaPublicacao } from './publicacaoQuestionarioService.js'

export type DimensaoPontuavel = {
  id: number; codigo: string; nome: string; ordem: number
  faixa_dimensao: { id: number; minimo: number; maximo: number; codigo: string; rotulo: string; texto_orientativo: string }[]
}
type Pergunta = { id: number; tipo: string; dimensao_id?: number | null; opcao_pergunta: { id: number; valor_numerico: number }[] }
export function calcularDimensoes(perguntas: Pergunta[], respostas: { perguntaId: number; opcaoId: number | null }[], dimensoes: DimensaoPontuavel[]) {
  return [...dimensoes].sort((a, b) => a.ordem - b.ordem).map(d => ({
    dimensao_id: d.id,
    ...calcularPontuacao(perguntas.filter(p => p.dimensao_id === d.id).map(p => ({ ...p, opcoes: p.opcao_pergunta })), respostas, d.faixa_dimensao),
  }))
}
export function falhasDasDimensoes(perguntas: Pergunta[], dimensoes: DimensaoPontuavel[]) {
  if (!dimensoes.length) return []
  const falhas: { campo: string; mensagem: string }[] = []
  const ids = new Set(dimensoes.map(d => d.id))
  if (perguntas.some(p => p.tipo !== 'aberta' && (!p.dimensao_id || !ids.has(p.dimensao_id)))) {
    falhas.push({ campo: 'perguntas', mensagem: 'Cada pergunta pontuável deve pertencer a uma dimensão desta versão.' })
  }
  for (const d of dimensoes) {
    const daDimensao = perguntas.filter(p => p.dimensao_id === d.id && p.tipo !== 'aberta')
    const estrutura: EstruturaPublicacao = { periodo_reaplicacao_dias: 1, perguntas: daDimensao.map(p => ({ tipo: p.tipo, opcoes: p.opcao_pergunta })), faixas: d.faixa_dimensao }
    falhas.push(...falhasDePublicacao(estrutura).map(f => ({ ...f, campo: `dimensoes.${d.codigo}.${f.campo}` })))
  }
  return falhas
}
export type DimensaoGravada = {
  pontuacao: number
  dimensao: { codigo: string; nome: string; ordem: number }
  faixa_dimensao: { codigo: string; rotulo: string; texto_orientativo: string }
}
export function apresentarDimensoes(itens?: DimensaoGravada[]) {
  return [...(itens ?? [])].sort((a, b) => a.dimensao.ordem - b.dimensao.ordem).map(r => ({
    codigo: r.dimensao.codigo, nome: r.dimensao.nome, pontuacao: r.pontuacao,
    faixa: { codigo: r.faixa_dimensao.codigo, rotulo: r.faixa_dimensao.rotulo, textoOrientativo: r.faixa_dimensao.texto_orientativo },
  }))
}
export const incluirDimensoes = { include: { dimensao: true, faixa_dimensao: true } } as const

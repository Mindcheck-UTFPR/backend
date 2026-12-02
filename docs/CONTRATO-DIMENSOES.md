# MIND-63 — cálculo por dimensão e faixa

## Comportamento

A soma geral e a faixa geral existentes continuam válidas. Cada versão pode configurar dimensões e suas faixas. Perguntas pontuáveis pertencem a uma dimensão dessa mesma versão; perguntas abertas não somam pontos. As faixas e os textos são configurados pelo administrador a partir do instrumento aprovado pelo PO. Não há dimensões, pesos, cortes ou orientação clínica inventados pelo sistema.

Versões antigas sem dimensões continuam funcionando, sem resultados dimensionais fictícios e sem recalcular dados anteriores.

## Configuração administrativa

`PUT /admin/questionarios/:questionarioId/versoes/:versaoId` mantém `perguntas` e `faixas` e aceita `dimensoes` (opcional; padrão `[]`). Cada pergunta aceita `dimensaoCodigo` (opcional; padrão `null`). O PUT substitui a estrutura do rascunho: ao editar um rascunho com dimensões, enviar também a lista de dimensões e suas associações. GET administrativo devolve esses campos; copiar uma versão copia as regras e remapeia as associações para novos IDs.

Exemplo **sintético**, usado somente em testes:

```json
{
  "perguntas": [{
    "texto": "Pergunta de teste", "tipo": "escala", "ordem": 1,
    "dimensaoCodigo": "area-a",
    "opcoes": [{ "texto": "Alternativa de teste", "valorNumerico": 2, "ordem": 1 }]
  }],
  "faixas": [{ "minimo": 2, "maximo": 2, "codigo": "geral", "rotulo": "Teste", "textoOrientativo": "Não é diagnóstico." }],
  "dimensoes": [{
    "codigo": "area-a", "nome": "Área sintética A", "ordem": 1,
    "faixas": [{ "minimo": 2, "maximo": 2, "codigo": "teste", "rotulo": "Teste", "textoOrientativo": "Não é diagnóstico." }]
  }]
}
```

Publicação recusa dimensões sem perguntas pontuáveis, perguntas sem dimensão quando há dimensões, associação a outra versão, faixas sobrepostas/com lacunas e soma fora de SMALLINT. Código e ordem da dimensão são únicos por versão; código da faixa é único por dimensão. Somente admin pode configurar/publicar; uma versão publicada é imutável.

## Cálculo e leitura

Envio direto e conclusão de rascunho usam o mesmo motor de soma/faixa existente. A soma por dimensão e a faixa correspondente são persistidas na mesma transação do resultado geral, ligadas à dimensão/faixa da versão respondida. Nenhum resultado é recalculado com uma nova versão.

Quando existirem dimensões persistidas, `resultado` inclui:

```json
{
  "pontuacao": 2,
  "faixa": { "codigo": "geral", "rotulo": "Teste", "textoOrientativo": "Não é diagnóstico." },
  "dimensoes": [{
    "codigo": "area-a", "nome": "Área sintética A", "pontuacao": 2,
    "faixa": { "codigo": "teste", "rotulo": "Teste", "textoOrientativo": "Não é diagnóstico." }
  }]
}
```

Esse formato aparece em conclusão/envio, `GET /avaliacoes/:id`, `GET /avaliacoes` e `GET /questionarios/:id/resultado`, sempre limitado à pessoa autenticada. Para resultados legados sem dimensões, a chave adicional é omitida, preservando o contrato anterior. O frontend recebe o resultado calculado; não deve somar respostas nem reinterpretar faixas. A apresentação visual por dimensão pode ser integrada usando esse contrato em MIND-135.

## Banco e deploy

Patch aditivo e repetível `006-pontuacao-dimensoes.sql`: tabelas `dimensao`, `faixa_dimensao`, `resultado_dimensao` e associação opcional em `pergunta`. FKs compostas impedem pergunta em dimensão de outra versão e resultado com faixa de outra dimensão. Não há migração fictícia de resultados legados. O deploy aplica o patch após o backup, antes de subir a API; o teste de deploy confere seis patches.

## Evidências

- Lint/build e 111 testes passaram localmente, com PostgreSQL isolado.
- Unidade: limites negativos/positivos, isolamento das somas, ordem independente de respostas, compatibilidade legada, validações de referências/faixas.
- Integração HTTP real: admin configura/publica; estudante não pode editar; envio e rascunho persistem duas dimensões iguais; nova versão copia regras e altera pesos sem modificar resultado antigo; histórico, detalhe e último resultado retornam as faixas originais; outro usuário recebe 404.
- Patch aplicado duas vezes no banco local de teste sem erro.

Executar `pnpm lint`, `pnpm build` e `RUN_DB_TESTS=1 pnpm test` com banco local `mindcheck_test`. Dados de testes são sintéticos; a PR não publica instrumento clínico nem altera produção.

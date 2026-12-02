# MIND-137 — Retomada e conclusão sob concorrência

## Problema e mudança

Aberturas simultâneas e publicação de outra versão podiam criar rascunhos paralelos. Dois salvamentos da mesma revisão também podiam falhar com erro interno antes da verificação de revisão.

Serializada a abertura, salvamento e conclusão pela mesma trava por usuário; retomada busca rascunho do instrumento, preservando a versão original; envio direto revalida a existência de rascunho dentro da transação.

## Contrato

POST /questionarios/:id/rascunho retorna 201 na primeira abertura e 200 nas repetições; todas apontam para o mesmo id. PUT /avaliacoes/:id exige revisão atual: envio concorrente retorna 409 CONFLITO_AVALIACAO e não perde a resposta já salva. POST /avaliacoes/:id/concluir é idempotente. Consulta/edição/conclusão de outro usuário retornam 404.

## Evidências locais

Lint, build e 106 testes passaram, incluindo PostgreSQL isolado. A regressão HTTP usa contas e instrumentos sintéticos, sem dados clínicos. Testa acesso indevido, persistência e versão original, além dos casos de concorrência (137) ou empate/paginação/ausência de resultado (138). `RUN_DB_TESTS=1 pnpm test`; usar exclusivamente o banco local `mindcheck_test`.

A branch parte de develop 6f6968a; preserva a integração 0.0.4. Não altera versão da aplicação nem publica em produção.

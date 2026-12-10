# MIND-138 — Resultado e histórico próprios com paginação estável

## Problema e mudança

Conclusões com o mesmo horário não tinham desempate. Registros legados concluídos sem resultado podiam ocupar páginas ou ocultar um resultado anterior válido.

Aplicada ordenação por conclusão e id decrescentes; consulta filtra avaliações concluídas com resultado persistido antes de paginar; mantidas versão/faixa originais e proteção de acesso próprio.

## Contrato

GET /avaliacoes?pagina=1&limite=20&questionarioId=1 retorna {avaliacoes:[...],temProxima:boolean}. GET /questionarios/:id/resultado retorna a conclusão válida mais recente. GET /avaliacoes/:id retorna detalhe da própria pessoa; outro usuário recebe 404. As consultas têm Cache-Control: no-store e a lista não contém respostas individuais.

## Evidências locais

Lint, build e 106 testes passaram, incluindo PostgreSQL isolado. A regressão HTTP usa contas e instrumentos sintéticos, sem dados clínicos. Testa acesso indevido, persistência e versão original, além dos casos de concorrência (137) ou empate/paginação/ausência de resultado (138). `RUN_DB_TESTS=1 pnpm test`; usar exclusivamente o banco local `mindcheck_test`.

A branch parte de develop 6f6968a; preserva a integração 0.0.4. Não altera versão da aplicação nem publica em produção.

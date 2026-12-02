# Mindcheck 0.0.4 — integração e revisão de código

## Entrega

Integra PRs backend #21–24 e frontend #26–28, preservando autores e commits por merge. Inclui perfil e alteração de senha, catálogo real, respostas com rascunho no servidor, retomada, revisão, conclusão, resultado e histórico de avaliações. A home consulta check-ins reais; acesso administrativo é restrito por papel.

Correções: publicação serializada e imutável, limites numéricos, conclusão sem duplicação concorrente, migração de avaliações legadas, retorno das perguntas da versão original, retomada no catálogo após troca de versão e aplicação dos cinco patches no deploy com backup prévio. Senha atual incorreta não encerra uma sessão válida. Não são inventados resultados ou dados de humor.

## Verificação em 02/12/2026

- Backend: lint/build e 100 testes, incluindo PostgreSQL isolado, autorização, concorrência e preservação da versão original.
- Frontend: lint/build e 83 testes.
- Navegador com API/PostgreSQL reais: login, perfil, senha incorreta sem logout, catálogo, resposta, persistência após recarga, conclusão, resultado, histórico e detalhe. Sem erros JavaScript. Detalhe sem rolagem horizontal em 320/390/1280 px.
- Testes usam contas e questionário sintéticos locais, sem instrumento clínico ou dados reais de saúde.
- Build frontend tem aviso de tamanho de bundle; não bloqueia compilação, mas otimização de carregamento continua recomendada.

## Limites conhecidos

O dashboard ainda exibe estado de integração pendente: a PR backend #23 entrega contrato, não endpoints de agregados. Editor/lista/prévia de administração ainda não implementam CRUD completo. Resultados atuais têm soma/faixa por questionário, sem cálculo por dimensão. Instrumento autorizado/seed, recuperação de acesso, exportação/exclusão de dados, QA final Android, restauração de backup e rollback continuam pendentes. Não considerar essas partes concluídas por causa deste release.

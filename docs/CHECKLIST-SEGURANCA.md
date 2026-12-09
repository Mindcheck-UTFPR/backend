# Checklist de segurança da integração

Validação entre as páginas e a API, sob a história MIND-139. Não implementa de novo os limites, os headers e o CORS (MIND-81) nem o formato da auditoria de publicação (MIND-83).

Os exemplos abaixo usam dados sintéticos. A resposta de erro continua `{ "erro": { "codigo", "mensagem" } }`.

## Checklist

- Sessão ausente ou token inválido em check-in, avaliação, perfil e administração responde `401` `SESSAO_INVALIDA`.
- Papel `usuario` em `/admin` responde `403` `ACESSO_NEGADO` e não grava questionário nem lê a auditoria.
- Check-in e avaliação de outra conta não são devolvidos. A busca filtra `usuario_id` da sessão. `usuarioId` na query do check-in é entrada inválida.
- Login incorreto responde `401` `CREDENCIAIS_INVALIDAS`, com a frase "E-mail ou senha incorretos."
- Campo extra de senha ou humor no perfil responde `400` e não altera a conta.
- Log de falha inesperada é a frase `erro interno`. O Prisma não registra parâmetros de query. A resposta e o log não levam senha, token, humor nem resposta.

## Fora desta validação

- Headers, CORS, teto de corpo e limite por IP: MIND-81.
- Campos gravados na auditoria de publicação: MIND-83 e `docs/CONTRATO-ACESSO-ADMIN.md`.
- Cópia e anonimização da própria conta: MIND-33.

## Evidência automatizada

| Verificação | Onde |
| --- | --- |
| Acesso indevido e ausência de senha, token, humor e resposta no log | `src/checklistSeguranca.test.ts` |
| Check-in de outra conta no PostgreSQL, com dado sintético | `src/checkin.integration.test.ts` |
| Avaliação de outra conta | `src/avaliacao.test.ts` |
| Administração sem sessão e com papel `usuario` | `src/administracao.test.ts` |
| Erro interno sem a mensagem original | `src/middlewares/errosMiddleware.test.ts` |

O CI sobe o PostgreSQL de teste e define `RUN_DB_TESTS=1`. Fora do CI, o teste de check-in com banco só roda com essa variável e com `DATABASE_URL` em `mindcheck_test` no localhost.

## Passos para QA

1. Na pasta `backend`, rode `pnpm test`.
2. Envie `POST /auth/login` com um e-mail inexistente e uma senha qualquer. A resposta é `401` e o texto não repete a senha.
3. Sem o cabeçalho `Authorization`, envie `POST /checkins` com um humor. A resposta é `401` e nenhum check-in é gravado.
4. Entre com uma conta de papel `usuario` e chame `POST /admin/questionarios`. A resposta é `403`.
5. Com a conta B, consulte o id de check-in ou de avaliação da conta A. A resposta é `404`.

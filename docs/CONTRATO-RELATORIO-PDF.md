# Relatório de avaliação em PDF (MIND-29/30)

`GET /avaliacoes/:avaliacaoId/relatorio.pdf` com Bearer da conta autenticada. O identificador é o da avaliação concluída (`id` do item no histórico), não o do questionário nem do registro de pontuação.

- **200**: `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="mindcheck-relatorio.pdf"` e `Cache-Control: no-store`. O PDF contém o título do instrumento, a versão respondida, a data de conclusão no horário de Brasília, a pontuação, a faixa, a orientação e as dimensões quando gravadas. O resultado é informativo, não é diagnóstico.
- **400**: identificador inválido. **401**: sessão ausente ou inválida. **404**: relatório indisponível (inclusive avaliação não concluída ou sem resultado).
- O documento é gerado em memória com o resultado persistido, sem recolher respostas particulares, nome ou e-mail. Não é persistido no servidor e não é enviado por e-mail.

A fonte Inter (SIL OFL 1.1) é incorporada no documento a partir da dependência `@fontsource/inter`; não há busca externa de fonte durante a geração.

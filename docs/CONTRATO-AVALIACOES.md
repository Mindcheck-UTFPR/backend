# Versão respondida e conclusão — MIND-25

Esta entrega ainda depende da integração frontend. Não representa conclusão de toda a história MIND-25 nem implementação de cálculo por dimensões.

`GET /questionarios/:id` autenticado retorna `questionario.comprovanteVersao`, assinado para a conta, o questionário e a versão exibida. O cliente deve guardar o comprovante apenas durante a execução e enviá-lo em `POST /questionarios/:id/avaliacoes`:

```json
{ "comprovanteVersao": "<comprovante devolvido pelo servidor>", "respostas": [{ "perguntaId": 1, "opcaoId": 5 }] }
```

Um comprovante válido permite concluir com a versão original mesmo após outra versão se tornar ativa. Não pode ser reutilizado por outra conta ou em outro questionário. Para compatibilidade, clientes antigos podem omitir o campo, mas nesse caso a versão ativa no envio é usada; esse fallback não garante a versão apresentada na abertura.

Rascunhos preservam a versão em `avaliacao.versao_id` e usam revisão otimista nos salvamentos e na conclusão. Não trocar um rascunho para uma versão nova implicitamente. Conclusão repetida do mesmo rascunho devolve o resultado anterior.

Conclusões concorrentes de uma conta são serializadas no PostgreSQL e revalidam o prazo de reaplicação antes de gravar. Não registrar comprovantes, respostas ou resultados individuais nos logs.

A migração `005-avaliacao-rascunho.sql` recupera `concluida_em` de resultados antigos antes de criar o índice de rascunhos abertos. Aplicar em ambiente de teste e com backup antes de produção. Os testes cobrem troca de versão ativa, acesso indevido, três envios simultâneos e preservação de resultados legados.

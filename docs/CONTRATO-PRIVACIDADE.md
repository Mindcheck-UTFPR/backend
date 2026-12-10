# Contrato de exportação e anonimização da própria conta (MIND-33)

Status: **definido para esta entrega**. Cobre as partes de exportação (MIND-79) e de exclusão ou anonimização (MIND-80).

Não há documento de retenção aprovado pelo grupo. Esta entrega não inventa prazo legal, não coleta um novo aceite e não declara conformidade. O prazo de 24 horas abaixo é só o tempo em que a cópia fica disponível para download.

## Regras

- Toda rota exige `Authorization: Bearer <accessToken>` e sessão válida. A conta é a da sessão. O corpo não escolhe `usuarioId`.
- A pessoa só consulta e baixa os próprios pedidos. Protocolo de outra conta responde `404`.
- O pedido é gravado com protocolo, estado, prazo e resultado. O arquivo exportado não fica armazenado.
- A exclusão exige `{ "confirmar": true }`. Sem essa confirmação, nada é alterado.
- A exclusão anonimiza nome, e-mail e senha e revoga as sessões da conta. Check-ins, respostas, resultados e publicações permanecem. Apagar esses registros exigiria a regra de retenção que ainda não existe.
- A tela não deve dizer que a conta foi apagada. O resultado devolvido descreve a anonimização e o que foi preservado.
- Cache: `Cache-Control: no-store`. Logs sem humor, resposta, senha, hash ou token.

## Rotas

Prefixo interno `/privacidade`. O Nginx publica `/api/privacidade`.

| Método | Caminho | Efeito |
| --- | --- | --- |
| `GET` | `/privacidade` | Último pedido de exportação e último de exclusão. Ambos podem ser `null`. |
| `POST` | `/privacidade/exportacao` | Registra a cópia. Se já houver pedido aberto, devolve o mesmo. |
| `GET` | `/privacidade/exportacao/:protocolo` | JSON da própria conta, enquanto o pedido estiver `pronto` e dentro do prazo. |
| `POST` | `/privacidade/exclusao` | Confirma a anonimização. Um pedido já concluído é devolvido de novo, sem repetir a alteração. |

Pedido:

```json
{ "protocolo": "…", "estado": "pronto", "prazo": "2026-12-07T14:00:00.000Z", "resultado": "…" }
```

Estados: `recebido`, `processando`, `pronto`, `concluido`, `falhou`. Nesta entrega a cópia nasce `pronto` e a anonimização nasce `concluido`.

Erros: `401 SESSAO_INVALIDA`, `400 ENTRADA_INVALIDA`, `404 PEDIDO_NAO_ENCONTRADO`, `410 PRAZO_ENCERRADO`.

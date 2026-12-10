# Checklist de release

Registro depois da publicação. Não repete o provisionamento da VM. O teste de retorno roda num diretório temporário, sem a máquina de produção e sem segredo.

## SHA

Anote os três valores no momento da release. Use o identificador completo de 40 caracteres.

| Momento | SHA |
| --- | --- |
| Em execução antes | |
| Publicado nesta release | |
| Em execução depois | |

No sucesso, o terceiro é igual ao segundo e `current` aponta para `releases/<SHA>`. Se a subida da API falhar, o terceiro permanece o primeiro: o script sobe de novo a release anterior e só então consulta `/health` e `/health/ready`.

## Depois do deploy

- `GET /health` responde que o processo está no ar.
- `GET /health/ready` responde que o PostgreSQL conectou.
- A aplicação abre no HTTPS já configurado.
- `current` aponta para o SHA esperado.
- O volume do PostgreSQL não foi recriado. Não executar `docker compose down -v`.

## Rollback já exercitado

- API: `bash deploy/test_rollback.sh`. A release nova falha ao subir, `current` continua na anterior, `/health` e `/health/ready` são consultados depois do retorno, e um arquivo marcado no diretório permanece. O comando não contém `down`.
- Frontend: `bash deploy/test_rollback.sh`. Publicar o SHA novo e, em seguida, o SHA anterior devolve `current` sem apagar as duas páginas.

O retorno da API não desfaz patch já aplicado no banco. Por isso o patch é aditivo.

## Backup

O healthcheck não comprova backup nem restauração. Essa prova continua na MIND-84. O `pg_dump` gravado antes do patch não substitui o teste de restauração.

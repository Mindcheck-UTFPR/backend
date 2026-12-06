# Backup e restauração do PostgreSQL

Processo local e da VM. O arquivo de backup e a senha ficam fora do Git. Esta prova usa um banco temporário e um valor sintético. Ela não substitui a cópia guardada fora da máquina Oracle.

## O que os scripts fazem

- `deploy/backup.sh` grava um `pg_dump` em formato customizado e mantém só os arquivos mais recentes. O padrão é 7 (`BACKUP_RETER`).
- `deploy/restaurar.sh` só restaura num banco cujo nome começa com `mindcheck_restaure_`. O banco `mindcheck` não é aceito.
- Os dois recusam gravar o dump dentro do repositório.

## Prova sem a VM

Com o PostgreSQL de teste escutando só em `127.0.0.1`:

```powershell
$env:PGHOST = '127.0.0.1'
$env:PGPORT = '5432'
$env:PGUSER = 'mindcheck'
$env:PGPASSWORD = 'mindcheck'
bash deploy/test_backup.sh
```

O teste cria `mindcheck_backup_origem`, grava a palavra `sintetico-backup`, restaura em `mindcheck_restaure_demo`, confere o valor e apaga os dois bancos. Também confirma que um destino dentro do repositório é recusado e que a retenção descarta o dump mais antigo.

## Na VM, quando houver acesso

No diretório da release, com o `.env` privado que já está na máquina:

```bash
BACKUP_VIA_COMPOSE=1 PGUSER=mindcheck PGDATABASE=mindcheck BACKUP_RETER=7 \
  bash deploy/backup.sh /var/backups/mindcheck
```

Copie o `.dump` para fora da VM. O disco único não sobrevive à perda da instância. Para testar a restauração lá, use um nome `mindcheck_restaure_` e apague esse banco ao terminar. Não restaure por cima de `mindcheck`.

#!/usr/bin/env bash
# Prova backup, retenção e restauração num banco temporário. Não usa a VM.
set -euo pipefail
diretorio=$(cd "$(dirname "$0")" && pwd)
repositorio=$(cd "$diretorio/.." && pwd)
host=${PGHOST:?Defina PGHOST.}
porta=${PGPORT:-5432}
usuario=${PGUSER:?Defina PGUSER.}
: "${PGPASSWORD:?Defina PGPASSWORD.}"
[[ "$host" == 127.0.0.1 || "$host" == localhost ]]
origem=mindcheck_backup_origem
restaure=mindcheck_restaure_demo
export PGHOST="$host" PGPORT="$porta" PGUSER="$usuario" PGPASSWORD
psql_admin=(psql -h "$host" -p "$porta" -U "$usuario" -d postgres -v ON_ERROR_STOP=1 --no-password)

limpar() {
  "${psql_admin[@]}" -c "DROP DATABASE IF EXISTS $origem" >/dev/null 2>&1 || true
  "${psql_admin[@]}" -c "DROP DATABASE IF EXISTS $restaure" >/dev/null 2>&1 || true
  rm -rf -- "$area"
}
area=$(mktemp -d /tmp/mindcheck-backup-XXXXXXXX)
trap limpar EXIT

set +e
PGDATABASE=$origem bash "$diretorio/backup.sh" "$repositorio" >/dev/null 2>"$area/recusa"
recusa=$?
set -e
test "$recusa" -eq 2
grep -q 'fora do repositorio' "$area/recusa"

set +e
bash "$diretorio/restaurar.sh" "$area/inexistente.dump" mindcheck >/dev/null 2>"$area/producao"
proibido=$?
set -e
test "$proibido" -ne 0

"${psql_admin[@]}" -c "DROP DATABASE IF EXISTS $origem"
"${psql_admin[@]}" -c "CREATE DATABASE $origem"
psql -h "$host" -p "$porta" -U "$usuario" -d "$origem" -v ON_ERROR_STOP=1 --no-password \
  -c "CREATE TABLE marca (valor text); INSERT INTO marca (valor) VALUES ('sintetico-backup');"
printf 'velho\n' > "$area/mindcheck-20000101T000000Z-1.dump"
printf 'velho\n' > "$area/mindcheck-20000102T000000Z-1.dump"
touch -d '2000-01-01 00:00:00 UTC' "$area/mindcheck-20000101T000000Z-1.dump"
touch -d '2000-01-02 00:00:00 UTC' "$area/mindcheck-20000102T000000Z-1.dump"

PGDATABASE=$origem BACKUP_RETER=2 bash "$diretorio/backup.sh" "$area" > "$area/saida"
grep -q 'Backup gravado: mindcheck-' "$area/saida"
test ! -e "$area/mindcheck-20000101T000000Z-1.dump"
test -e "$area/mindcheck-20000102T000000Z-1.dump"
test "$(find "$area" -maxdepth 1 -type f -name 'mindcheck-*.dump' | wc -l | tr -d ' ')" -eq 2
dump=$(find "$area" -maxdepth 1 -type f -name 'mindcheck-*.dump' ! -name 'mindcheck-2000*' -size +0c | head -n 1)
test -n "$dump"

bash "$diretorio/restaurar.sh" "$dump" "$restaure"
valor=$(psql -h "$host" -p "$porta" -U "$usuario" -d "$restaure" -v ON_ERROR_STOP=1 --no-password -tAc "SELECT valor FROM marca")
test "$valor" = 'sintetico-backup'
echo "Backup e restauracao conferidos com o valor sintetico-backup. Retencao ficou em 2 arquivos."

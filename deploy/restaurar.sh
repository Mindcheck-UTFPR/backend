#!/usr/bin/env bash
# Restaura um dump somente num banco mindcheck_restaure_*. Nunca no banco de produção.
set -euo pipefail
arquivo=${1:?Informe o arquivo .dump.}
banco=${2:?Informe o banco de restauracao.}
usuario=${PGUSER:?Defina PGUSER.}
[[ "$usuario" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]]
[[ "$banco" =~ ^mindcheck_restaure_[a-z0-9]+$ ]]
[[ "$arquivo" == *.dump ]]
test -s "$arquivo"

repositorio=$(cd "$(dirname "$0")/.." && pwd)
if [[ "${BACKUP_VIA_COMPOSE:-}" == 1 ]]; then
  compose_file=${COMPOSE_FILE:-$repositorio/compose.production.yml}
  env_file=${COMPOSE_ENV:-$repositorio/.env}
  test -f "$compose_file"
  test -f "$env_file"
  compose=(docker compose --env-file "$env_file" -f "$compose_file" exec -T postgres)
  "${compose[@]}" psql -U "$usuario" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $banco"
  "${compose[@]}" psql -U "$usuario" -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $banco"
  "${compose[@]}" pg_restore -U "$usuario" -d "$banco" --no-owner --no-acl < "$arquivo"
else
  : "${PGPASSWORD:?Defina PGPASSWORD.}"
  psql=(psql -h "${PGHOST:-127.0.0.1}" -p "${PGPORT:-5432}" -U "$usuario" -d postgres -v ON_ERROR_STOP=1 --no-password)
  "${psql[@]}" -c "DROP DATABASE IF EXISTS $banco"
  "${psql[@]}" -c "CREATE DATABASE $banco"
  pg_restore \
    -h "${PGHOST:-127.0.0.1}" \
    -p "${PGPORT:-5432}" \
    -U "$usuario" \
    -d "$banco" \
    --no-owner \
    --no-acl \
    --no-password \
    "$arquivo"
fi
echo "Restauracao concluida no banco $banco."

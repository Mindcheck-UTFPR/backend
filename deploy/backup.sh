#!/usr/bin/env bash
# Grava um pg_dump fora do repositório e apaga os arquivos mais antigos.
set -euo pipefail
destino_informado=${1:?Informe o diretorio do backup, fora do repositorio.}
reter=${BACKUP_RETER:-7}
usuario=${PGUSER:?Defina PGUSER.}
banco=${PGDATABASE:?Defina PGDATABASE.}
[[ "$reter" =~ ^[1-9][0-9]*$ ]]
[[ "$usuario" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]]
[[ "$banco" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]]

repositorio=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p -- "$destino_informado"
destino=$(cd "$destino_informado" && pwd)
if [[ -e "$repositorio/.git" ]]; then
  case "$destino" in
    "$repositorio"|"$repositorio"/*)
      echo 'O backup fica fora do repositorio.' >&2
      exit 2
      ;;
  esac
fi

umask 077
arquivo="$destino/mindcheck-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
if [[ "${BACKUP_VIA_COMPOSE:-}" == 1 ]]; then
  compose_file=${COMPOSE_FILE:-$repositorio/compose.production.yml}
  env_file=${COMPOSE_ENV:-$repositorio/.env}
  test -f "$compose_file"
  test -f "$env_file"
  docker compose --env-file "$env_file" -f "$compose_file" exec -T postgres \
    pg_dump -U "$usuario" -d "$banco" -Fc < /dev/null > "$arquivo"
else
  : "${PGPASSWORD:?Defina PGPASSWORD.}"
  pg_dump \
    -h "${PGHOST:-127.0.0.1}" \
    -p "${PGPORT:-5432}" \
    -U "$usuario" \
    -d "$banco" \
    -Fc \
    --no-password \
    > "$arquivo"
fi
test -s "$arquivo"

mapfile -t existentes < <(find "$destino" -maxdepth 1 -type f -name 'mindcheck-*.dump' -printf '%T@ %p\n' | sort -nr | awk '{print $2}')
if (( ${#existentes[@]} > reter )); then
  for ((i = reter; i < ${#existentes[@]}; i++)); do
    rm -f -- "${existentes[$i]}"
  done
fi
echo "Backup gravado: $(basename "$arquivo")"

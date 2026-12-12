#!/usr/bin/env bash
set -euo pipefail
root=${1:?Diretorio de deploy ausente}
sha=${2:?Commit ausente}
[[ "$root" =~ ^/[a-zA-Z0-9/_-]+$ && "$root" != / ]]
[[ "$sha" =~ ^[a-f0-9]{40}$ ]]
test -s "$root/.env"
mkdir -p "$root/releases"
exec 9>"$root/deploy.lock"
flock -w 900 9
release="$root/releases/$sha"
if [[ ! -d "$release" ]]; then
  staging=$(mktemp -d "$root/releases/.incoming.XXXXXXXX")
  tar -xzf "$HOME/backend-$sha.tgz" -C "$staging"
  test -s "$staging/compose.production.yml"
  chmod -R a+rX "$staging"
  mv "$staging" "$release"
fi
previous=$(cd "$root/current" 2>/dev/null && pwd -P || true)
compose() {
  RELEASE_SHA="$sha" docker compose --env-file "$root/.env" -f "$release/compose.production.yml" "$@"
}
compose config --quiet
compose build api
compose up -d --wait --wait-timeout 120 postgres
# Patch aditivo compatível com a release anterior. Nunca recriar/apagar o volume.
umask 077
mkdir -p "$root/backups"
backup=$(mktemp "$root/backups/pre-auth-$sha.XXXXXXXX.dump")
# O script chega por `ssh ... bash -s`: pg_dump nao pode consumir seu stdin.
compose exec -T postgres pg_dump -U mindcheck -d mindcheck -Fc < /dev/null > "$backup"
test -s "$backup"
compose exec -T postgres psql -U mindcheck -d mindcheck -v ON_ERROR_STOP=1 --single-transaction < "$release/prisma/patches/001-usuario-papel.sql"
compose exec -T postgres psql -U mindcheck -d mindcheck -v ON_ERROR_STOP=1 --single-transaction < "$release/prisma/patches/002-checkin-intensidade-opcional.sql"
for patch in 003-questionario-versao-publicada-em.sql 004-publicacao-questionario.sql 005-avaliacao-rascunho.sql 006-pontuacao-dimensoes.sql 006-recuperacao-acesso.sql 007-pedido-privacidade.sql 008-perfil-foto.sql; do
  compose exec -T postgres psql -U mindcheck -d mindcheck -v ON_ERROR_STOP=1 --single-transaction < "$release/prisma/patches/$patch"
done
check_api() {
  curl --fail --silent --show-error --max-time 20 http://127.0.0.1:3000/health &&
    curl --fail --silent --show-error --max-time 20 http://127.0.0.1:3000/health/ready &&
    curl --fail --silent --show-error --max-time 20 http://127.0.0.1:3000/auth/config
}
if ! compose up -d --wait --wait-timeout 180 || ! check_api; then
  if [[ -n "$previous" && -f "$previous/compose.production.yml" ]]; then
    anterior=$(basename "$previous")
    if RELEASE_SHA="$anterior" docker compose --env-file "$root/.env" -f "$previous/compose.production.yml" up -d --wait --wait-timeout 180 && check_api; then
      echo "Rollback: SHA anterior $anterior; SHA recusado $sha." >&2
    else
      echo 'Rollback não confirmado; verifique os containers.' >&2
    fi
  fi
  echo 'Deploy falhou; verifique os containers e a release anterior.' >&2
  exit 1
fi
ln -sfn "$release" "$root/current.next"
mv -Tf "$root/current.next" "$root/current"
echo "Backend publicado: $sha"

#!/usr/bin/env bash
set -euo pipefail
export MODE=${1:-startup-failure}
script=$(cd "$(dirname "$0")" && pwd)/publish.sh
fixture=$(mktemp -d /tmp/mindcheck-rollback-test-XXXXXXXX)
trap 'rm -rf -- "$fixture"' EXIT
anterior=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
novo=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
root="$fixture/app"
nova="$root/releases/$novo"
mkdir -p "$fixture/bin" "$root/releases/$anterior/prisma/patches" "$nova/prisma/patches" "$root/backups"
printf 'fixture\n' > "$root/.env"
printf 'preservado\n' > "$root/dados-sinteticos"
printf 'name: anterior\n' > "$root/releases/$anterior/compose.production.yml"
printf 'name: nova\n' > "$nova/compose.production.yml"
for patch in 001-usuario-papel.sql 002-checkin-intensidade-opcional.sql 003-questionario-versao-publicada-em.sql 004-publicacao-questionario.sql 005-avaliacao-rascunho.sql 006-pontuacao-dimensoes.sql 006-recuperacao-acesso.sql 007-pedido-privacidade.sql 008-perfil-foto.sql; do
  printf 'SELECT 1;\n' > "$nova/prisma/patches/$patch"
done
ln -s "$root/releases/$anterior" "$root/current"
cat > "$fixture/bin/docker" <<MOCK
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "\$*" >> "\$DEPLOY_TEST_CALLS"
if [[ "\$*" == *'$nova/compose.production.yml'* && "\$*" == *'--wait-timeout 180'* && "\$MODE" == startup-failure ]]; then
  exit 1
fi
if [[ "\$*" == *'$anterior/compose.production.yml'* && "\$*" == *'--wait-timeout 180'* ]]; then
  touch "\$DEPLOY_TEST_OLD_STARTED"
fi
if [[ "\$*" == *' pg_dump '* ]]; then
  cat > /dev/null
  printf 'backup fixture\n'
elif [[ "\$*" == *' psql '* ]]; then
  cat > /dev/null
fi
MOCK
cat > "$fixture/bin/flock" <<'MOCK'
#!/usr/bin/env bash
exit 0
MOCK
cat > "$fixture/bin/curl" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$DEPLOY_TEST_CALLS"
if [[ "$MODE" == ready-failure && "$*" == */health/ready && ! -f "$DEPLOY_TEST_OLD_STARTED" ]]; then exit 22; fi
printf '{"status":"ok"}\n'
MOCK
chmod +x "$fixture/bin/docker" "$fixture/bin/curl" "$fixture/bin/flock"
export PATH="$fixture/bin:$PATH"
export DEPLOY_TEST_OLD_STARTED="$fixture/old-started"
export DEPLOY_TEST_CALLS="$fixture/calls"
set +e
bash -s -- "$root" "$novo" < "$script" > "$fixture/output" 2> "$fixture/err"
status=$?
set -e
test "$status" -eq 1
test "$(cd "$root/current" && pwd -P)" = "$root/releases/$anterior"
grep -q "Rollback: SHA anterior $anterior; SHA recusado $novo." "$fixture/err"
grep -q "$anterior/compose.production.yml" "$fixture/calls"
grep -q '/health/ready' "$fixture/calls"
test "$(grep -c 'down' "$fixture/calls" || true)" -eq 0
test "$(find "$root/backups" -name '*.dump' -type f -size +0c | wc -l)" -eq 1
cmp "$root/dados-sinteticos" <(printf 'preservado\n')
awk -v anterior="$anterior" '
  index($0, anterior) && index($0, "--wait-timeout 180") { voltou = 1 }
  voltou && index($0, "/health/ready") { ok = 1 }
  END { exit !ok }
' "$fixture/calls"
if [[ "$MODE" == ready-failure ]]; then
  test "$(grep -c /health/ready "$fixture/calls")" -eq 2
fi
echo "Rollback no fixture: SHA anterior $anterior; SHA recusado $novo; current permaneceu no anterior."

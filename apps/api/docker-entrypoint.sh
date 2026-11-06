#!/bin/sh
# Runs at container start, before the API binds a port.
set -eu

echo "[entrypoint] waiting for database"
i=0
until node -e "const{PrismaClient}=require('@prisma/client');new PrismaClient().\$queryRaw\`SELECT 1\`.then(()=>process.exit(0)).catch(()=>process.exit(1))"; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    echo "[entrypoint] database unreachable after 30 attempts, giving up"
    exit 1
  fi
  echo "[entrypoint] database unreachable, retry $i"
  sleep 4
done

# Migrations deliberately do NOT run here.
#
# They used to, on this line, before the API bound a port -- and with `set -e`
# a migration that could not apply exited the container instead of serving.
# `docker compose up -d api` has already replaced the old container by then, so
# a refused migration was a total outage with nothing left answering: 502 until
# someone rolled the image back by hand.
#
# The deploy now runs `migrate deploy` as its own step, against this same image,
# BEFORE the serving container is replaced. A migration that cannot apply fails
# the deploy while the old container is still serving. See
# .github/workflows/deploy.yml and docs/deploy-migration-runbook.md.
#
# The database wait above stays: the API needs its database at start either way,
# and a slow database must remain a wait rather than become a crash.

echo "[entrypoint] starting api"
exec "$@"

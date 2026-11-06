# Runbook: deploying the API and its migrations

The deploy applies migrations. A human with `psql` is not a second route — it
is a race the `concurrency` group cannot protect you from, because it only
serialises deploys against each other.

---

## How a deploy runs now

```
verify job   lint, typecheck, test, build        — a red check stops the deploy
build+push   image tagged :<sha> and :latest
on the box   docker compose pull api             — fetch the new image
             docker compose run --rm api … migrate deploy
             docker compose up -d api            — replace the serving container
health       poll /health/live for 150s
```

`set -e` is the first command on the box, so **a migration that cannot apply
aborts before `up -d`** and the old container keeps serving. That is the
difference from the 2026-11-05 outage, where migrations ran inside the serving
container after it had already replaced the old one: a refused migration exited
the process before it bound a port, and the API was simply gone.

### Pre-flight, once, before trusting the migrate step

Not yet verified — do this before the first deploy that relies on it.

```bash
# on the box, in /opt/faceoff
docker compose run --rm api node -e "console.log(new URL(process.env.DATABASE_URL).host)"
docker compose exec  api node -e "console.log(new URL(process.env.DATABASE_URL).host)"
```

The two hosts must match. If `run` prints nothing or a different host, the
compose file gives `DATABASE_URL` to the service in a way `run` does not
inherit — and the migrate step would migrate nothing while the deploy went
green. Fix the compose file before relying on it.

---

## When a deploy fails on migrations

The step fails and the old container is still serving. Nothing is on fire.

### 1. Read which migration, and why

```bash
docker compose logs --tail=120 api | sed -n '/applying migrations/,$p'
```

Or ask the database, which is authoritative:

```sql
SELECT migration_name, started_at, finished_at, rolled_back_at, logs
FROM _prisma_migrations ORDER BY started_at DESC LIMIT 5;
```

A row with `finished_at` null and `logs` populated is the one that failed.

### 2. If it is `global_teams`

`20261103140000_global_teams` refuses when anyone holds two team memberships.
This is deliberate: deciding which membership to delete is not a migration's
job. Teams used to be scoped per competition, so **anyone who entered two
competitions has two memberships by design** — expect this on any database that
ran competitions before the change. It fired on Aiven dev on 2026-11-03 with
three users.

```bash
psql "$DATABASE_URL" -f apps/api/prisma/diagnose-multi-team.sql
```

Read the `their_scores_for_this_team` column. The team somebody actually
competed for is the one carrying their score events; that is the membership to
keep. Then, one statement at a time, with the row in front of you:

```sql
DELETE FROM team_members WHERE id = '<membership_id to drop>';
```

Re-run the deploy. Do not re-run `migrate deploy` by hand.

### 3. If the chain stopped partway

Earlier migrations in the run are applied and stay applied; only the failing one
is incomplete. The sanctioned recovery is:

```bash
pnpm exec prisma migrate resolve --rolled-back <migration_name>
```

Then fix the cause and deploy again. Do not edit the migration — Prisma
checksums applied migrations, and an edit breaks `migrate deploy` on every
environment that already ran it.

---

## Rolling back the image

The build tags every image with its commit SHA as well as `latest`, so a
rollback is "run that tag", not "rebuild an old commit and hope".

```bash
aws ecr describe-images --repository-name faceoff-api \
  --query 'reverse(sort_by(imageDetails,&imagePushedAt))[:5].[imageTags[0],imagePushedAt]' \
  --output table
```

On the box, point the `api` service at that SHA tag and `docker compose up -d api`.
**`latest` keeps resolving to the newest image**, so a plain `pull` will fetch
the broken one again.

A rollback puts old code against a database the new migrations may already have
changed. Prisma migrations here are additive — new nullable columns, new tables
— so old code ignores what it does not know about. That holds for the current
set; it is not a general guarantee, and a migration that drops or renames a
column breaks it. Check before relying on it.

---

## Migrations currently pending on production

As of 2026-11-06, production has run none of the `feat/mixed-rounds` chain.
Two of them change data rather than structure, and both deserve a look before
the deploy that applies them:

- **`20261105090000_backfill_score_event_teams`** attributes team-round scores
  that were recorded with no team. It uses each person's *current* team and is
  not scoped by competition, so it will also attribute scores in finished
  competitions using rosters from after the fact.
- **`20261105210000_repair_backfilled_team_attribution`** undoes the part of
  that which is provably wrong — where the team was created after the score.
- **`20261106090000_clear_finished_team_attribution`** then clears team
  attribution in COMPLETED and ARCHIVED competitions outright, which is the
  case the repair cannot detect: a team that existed at the time but whose
  roster has changed since.

Before that deploy, run this read-only count against production and record it
here. It is how many attributions the last migration will clear:

```sql
SELECT count(*) FROM score_events se
JOIN competitions c ON c.id = se."competitionId"
WHERE se."teamId" IS NOT NULL AND c.state IN ('COMPLETED','ARCHIVED');
```

Production count on «date»: «record it here before deploying».
On Aiven dev this was 8 before the repair and 0 after.

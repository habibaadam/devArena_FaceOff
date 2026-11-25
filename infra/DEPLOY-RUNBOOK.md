# Runbook: deploying the API and its migrations

The deploy applies migrations. A human with `psql` is not a second route — it
is a race the `concurrency` group cannot protect you from, because it only
serialises deploys against each other.

---

## Before the FIRST deploy that uses this mechanism — do this, in this order

The pending chain is **not additive**. `20261103090000_drop_round_type` drops
`rounds.type`, and `20261103140000_global_teams` drops three `competitionId`
columns — and `drop_round_type` runs **before** the migration most likely to
fail. Prisma applies one migration per transaction, so an abort at
`global_teams` leaves `rounds.type` already gone while the old container is
still serving and still querying it. The general safety property of this
pipeline ("a failed deploy, not an outage") does **not** hold for this
particular set.

So do not let `global_teams` fire.

1. **Snapshot the database.** RDS console, or `aws rds
   create-db-snapshot`. Once this chain applies, image rollback is not a
   recovery path — see "Rolling back" below. The snapshot is the recovery path.

2. **Resolve the multi-team users first**, so the guard has nothing to object to:

   ```bash
   psql "$DATABASE_URL" -f apps/api/prisma/diagnose-multi-team.sql
   ```

   Read `their_scores_for_this_team`: the team somebody actually competed for is
   the one carrying their score events, and that is the membership to keep. This
   column is trustworthy at this moment specifically — `global_teams` runs
   before the backfill, so `score_events.teamId` has not yet been written to by
   it. Where both sides read 0, keep the earlier `joinedAt`.

   Then, one statement at a time, with the row in front of you:

   ```sql
   DELETE FROM team_members WHERE id = '<membership_id to drop>';
   ```

   Re-run the diagnostic until it returns no rows.

3. **Check the compose environment** (next section), then deploy.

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

Open the failed **Tell the instance to pull and restart** step in the Actions
run. The SSM output block holds Prisma's error. That is the only copy: the
migrate container runs with `--rm`, so its logs are gone, and the serving
container no longer migrates and never had them. (`get-command-invocation`
truncates around 24 KB, so read it promptly.)

Then ask the database, which is authoritative:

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

**A rollback is only available while the pending chain has NOT been applied.**

Rolling back puts old code against whatever schema the database now has. That is
survivable when every migration in flight is additive — new nullable columns,
new tables — because old code ignores what it does not know about. It is not
survivable for the current chain, which drops `rounds.type`, `teams.competitionId`,
`team_members.competitionId` and `team_join_requests.competitionId`. Prisma
Client issues explicit column lists, so old code hitting `rounds` after
`drop_round_type` gets `column rounds.type does not exist` on every query.

So:

| Situation | Recovery |
|---|---|
| Deploy failed **before** migrations applied | Roll back the image by SHA tag. Safe |
| Migrations applied, container will not start | **Not** image rollback. Fix forward, or restore the snapshot you took |
| Migrations aborted mid-chain | Earlier ones are applied. See "If the chain stopped partway" — and note the old container may now be degraded |

Check `_prisma_migrations` before choosing. Guessing here is how one outage
becomes two.

**After any aborted deploy, re-pin the compose file to the previous SHA tag.**
The abort happens after `docker compose pull`, so the broken `latest` is sitting
on the box, and the `docker image prune` never ran. Any later `docker compose up
-d api` — by you, or by a boot-time unit — would start the new code against a
half-migrated schema, and that one would be serving.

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

Two numbers, because one of them is created during the same deploy. Run both
read-only against production before deploying, and record them here.

**A — attributions already in settled competitions.** Likely 0 on production,
because the backfill that creates them has not run there yet. This on its own
is NOT the answer, which is the trap: it reads 0 and looks like nothing will
happen.

```sql
SELECT count(*) FROM score_events se
JOIN competitions c ON c.id = se."competitionId"
WHERE se."teamId" IS NOT NULL AND c.state IN ('COMPLETED','ARCHIVED');
```

**B — what the backfill will add there, earlier in the same deploy.** This is
the number that matters. It is a valid forecast because by the time the backfill
runs, `global_teams` has made `team_members.userId` unique, so each person
matches one team:

```sql
SELECT count(*) FROM score_events se
JOIN competitions c  ON c.id = se."competitionId"
JOIN rounds r        ON r.id = se."roundId"
JOIN team_members tm ON tm."userId" = se."userId"
WHERE se."teamId" IS NULL
  AND r."participationMode" <> 'INDIVIDUAL'
  AND c.state IN ('COMPLETED','ARCHIVED');
```

`A + B` is how many attributions the clear migration will remove. Every one is
copied to `score_event_team_attribution_cleared_20261106` first, so the decision
is reversible — see that migration's header for the restore statement.

Production, «date»: A = «…», B = «…».
On Aiven dev: A was 0 before the backfill and 8 after; B forecasts the 8.

### What the user will see afterwards

Every COMPLETED and ARCHIVED competition's **team** board goes empty, and reads
"No team standings for this competition." The individual board is untouched and
still shows exactly what each person scored.

Matchup cards in those competitions are stored rows and will render **0–0**,
because they sum the attributions that were just cleared. That is a known
consequence, not a separate bug; if it matters, hide fixtures for a settled
competition with no attributed scores before deploying.

---

## Why the pipeline is built this way

Most of the structure in `.github/workflows/deploy.yml` comes from something that went wrong.

**Migrations run before the serving container is replaced.** An earlier version ran them inside the new container as it started. When a migration could not apply, the container exited before it bound a port, and by then the old one was already gone, so the site was down until the image was rolled back by hand. Now a migration that cannot apply stops the deploy while the old container keeps answering. A failed deploy is annoying, but it is not an outage.

**The migrate step checks which database it is about to change.** The deploy compares the database host seen by the one-off migration container with the host seen by the running service, and aborts if they differ. A deploy that migrated the wrong database and still turned green would be worse than one that failed.

**The tests run again inside the deploy workflow.** A workflow cannot depend on another workflow, so the separate CI run did not stop a deploy. A merge commit that neither branch contained once reached `docker build` and broke it. The same lint, typecheck, test and build steps now run as a job the deploy needs. The build is included because it is the one command the image runs, and it uses a different TypeScript config than the typecheck.

**Images are tagged with the commit SHA.** Rolling back means deploying an earlier tag, not rebuilding old code and hoping.

**A concurrency group stops two deploys from racing.**

**The deploy polls SSM instead of using its built-in waiter.** The waiter gives up after about 100 seconds, and a pull, a migration and a restart can take longer. A pipeline that reports failure while the release is succeeding sends the operator toward an unnecessary rollback.

**The OIDC trust policy has to match GitHub's hardened subject claim.** With that option on, the `sub` claim carries the numeric owner and repository IDs alongside the names. A trust policy written from the documentation never matches, and AWS reports only that the role cannot be assumed, which looks identical to a missing provider or a wrong branch. If an assume fails and the policy reads correctly, print the token's claims from a workflow step (the claims, never the raw token) and write the policy against what GitHub actually sends.

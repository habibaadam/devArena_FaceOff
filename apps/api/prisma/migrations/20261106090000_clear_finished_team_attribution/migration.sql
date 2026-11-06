-- Clear team attribution in competitions whose standings are settled.
--
-- 20261105090000_backfill_score_event_teams attributed team-round scores using
-- each person's CURRENT team, joined on userId alone with nothing tying the
-- team to the competition or to the era. TeamMember.userId is unique, so that
-- stamped today's team onto every unattributed score in every competition --
-- COMPLETED and ARCHIVED included.
--
-- ScoreEvent.teamId is a frozen denormalisation, and the whole reason it is
-- frozen is that a finished competition's standings must not move when a roster
-- does. A backfill using today's rosters is exactly the thing it was frozen
-- against.
--
-- 20261105210000_repair_backfilled_team_attribution removes the part that is
-- PROVABLE from the team's age: a team created after the score cannot have
-- earned it. This handles what that rule misses -- a team that already existed
-- but whose roster has changed since.
--
-- A sharper rule was considered and rejected. `team_members.joinedAt` records
-- when the CURRENT membership began, so `joinedAt > score.createdAt` proves the
-- person was not on that team when they scored -- strictly stronger than the
-- team-age rule, and it would preserve the attributions in settled competitions
-- that are actually correct. On the dev database all three rules select the
-- same 8 rows. It was rejected because `joinedAt` carries `@default(now())`:
-- if that column was ever added to a table that already held rows, every one of
-- them took the migration's timestamp, which is later than every historical
-- score -- and the rule would then null EVERYTHING. That is verifiable on dev
-- and not verifiable on production from here, and a rule that silently clears
-- everything when its assumption breaks is the wrong rule to run unattended.
--
-- The blanket state rule is blunter but its failure mode is bounded: it clears
-- settled competitions and nothing else, whatever the data looks like.
--
-- What this gives up, stated plainly: a finished competition loses its team
-- standings rather than showing ones that may be wrong. That is the right way
-- round. An invented standing is worse than an absent one, and the individual
-- board -- which was never affected -- still shows exactly what each person
-- scored.
--
-- Only COMPLETED and ARCHIVED. A running competition keeps its attribution:
-- those scores were written by the live path at score time, from the submitter's
-- team as it was, which is correct by construction.
--
-- What a user sees afterwards, so this is not a surprise on their own page:
-- every COMPLETED and ARCHIVED competition's TEAM board goes empty, because
-- leaderboard.service.ts admits a team to a settled competition only if it has
-- a score event carrying its teamId. The individual board is untouched.
-- Matchup cards in those competitions are stored rows and will read 0-0, since
-- matchups.service.ts sums the attributions this clears.
--
-- Reversible, because an UPDATE to NULL is not. Every row cleared is kept with
-- the teamId it had, so the decision can be revisited -- including by applying
-- the joinedAt rule above to the archive and restoring what it would have kept:
--
--   UPDATE score_events se SET "teamId" = a."teamId"
--   FROM score_event_team_attribution_cleared_20261106 a WHERE a.id = se.id;
--
-- On the database this was written against: 8 rows, 2 teams, 1 competition
-- (an ARCHIVED "Software Engineering Face-Off: Season 1").

CREATE TABLE IF NOT EXISTS "score_event_team_attribution_cleared_20261106" (
  "id"       UUID PRIMARY KEY,
  "teamId"   UUID NOT NULL,
  "clearedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO "score_event_team_attribution_cleared_20261106" ("id", "teamId")
SELECT se."id", se."teamId"
FROM "score_events" se
JOIN "competitions" c ON c."id" = se."competitionId"
WHERE se."teamId" IS NOT NULL
  AND c."state" IN ('COMPLETED', 'ARCHIVED')
ON CONFLICT ("id") DO NOTHING;

UPDATE "score_events" se
SET "teamId" = NULL
FROM "competitions" c
WHERE c."id" = se."competitionId"
  AND se."teamId" IS NOT NULL
  AND c."state" IN ('COMPLETED', 'ARCHIVED');

-- Opt-in public audience display. Off by default: turning it on publishes
-- participants' names and scores to anyone with the link.
ALTER TABLE "competitions" ADD COLUMN "publicStandings" BOOLEAN NOT NULL DEFAULT false;

-- A score event is upserted in place, so `createdAt` is when the challenge was
-- FIRST scored, not when the row last changed. Anything asking "what just
-- happened" needs the latter.
--
-- Added nullable, backfilled from createdAt, then made required: existing rows
-- have no better answer than the time they were first scored, and a plain
-- NOT NULL would refuse to apply against a table that already has rows.
ALTER TABLE "score_events" ADD COLUMN "updatedAt" TIMESTAMP(3);
UPDATE "score_events" SET "updatedAt" = "createdAt" WHERE "updatedAt" IS NULL;
ALTER TABLE "score_events" ALTER COLUMN "updatedAt" SET NOT NULL;

-- Ordering a "recent events" feed is the whole point of the column.
CREATE INDEX "score_events_competitionId_updatedAt_idx" ON "score_events"("competitionId", "updatedAt");

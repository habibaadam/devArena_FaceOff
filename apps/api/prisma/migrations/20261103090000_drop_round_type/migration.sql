-- A round is now a list of challenges of any kind.
--
-- `rounds.type` was MCQ, CODING or DEBUGGING. It was enforced against every
-- challenge added to a round, and it was also the participant's URL, so a round
-- could only ever be one format. A week's topic cannot be covered that way.
--
-- The type remains on `challenges`, which is the only place it was ever a fact
-- about the thing rather than a policy about the round.
--
-- This drops the recorded format of 24 existing rounds. Accepted deliberately:
-- they are test competitions, and the value is a label rather than anything
-- that was scored.
--
-- NOT INCLUDED, on purpose: `prisma migrate diff` also reports
--   DROP INDEX "score_events_competitionId_updatedAt_idx";
-- That index exists in the database and not in the schema, and it is
-- pre-existing drift unrelated to round types. Folding an unexplained index
-- drop into this migration would bury it. It is most likely deliberate, since
-- the leaderboard tie-breaks on MAX(se."updatedAt"), so it wants adding to the
-- schema rather than dropping from the database.

ALTER TABLE "rounds" DROP COLUMN "type";

DROP TYPE "RoundType";

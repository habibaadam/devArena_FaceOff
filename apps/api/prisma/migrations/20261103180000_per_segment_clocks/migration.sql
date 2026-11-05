-- A clock per part of a round, instead of one clock for the whole round.
--
-- `rounds.durationSeconds` plus one `round_attempts` row per (round, user) meant
-- a mixed round had exactly one clock. A round holding 15 questions, a coding
-- problem and a bug hunt gave all three of them 30 minutes between them, when an
-- organizer setting "30 minutes" against each kind means 30 minutes each.
--
-- Null per-kind duration means that part is UNTIMED, and that is a real setting
-- rather than an absence: untimed questions alongside a 45-minute coding problem
-- is a round an organizer may want, because difficulty need not match across
-- kinds. Nothing falls back to `durationSeconds`, which would need null to mean
-- both "inherit" and "no clock".

ALTER TABLE "rounds" ADD COLUMN "mcqDurationSeconds" INTEGER;
ALTER TABLE "rounds" ADD COLUMN "codingDurationSeconds" INTEGER;
ALTER TABLE "rounds" ADD COLUMN "debuggingDurationSeconds" INTEGER;

-- Copy the round's existing length onto every kind it actually holds, so no
-- existing round changes length for the kinds it has. A 30-minute round of 15
-- questions and a bug hunt becomes 30 minutes for each of the two, which is the
-- reading the organizer meant; a round with no duration stays untimed.
UPDATE "rounds" r SET "mcqDurationSeconds" = r."durationSeconds"
WHERE r."durationSeconds" IS NOT NULL AND EXISTS (
  SELECT 1 FROM "round_challenges" rc
  JOIN "challenges" c ON c."id" = rc."challengeId"
  WHERE rc."roundId" = r."id" AND c."type" = 'MCQ'
);

UPDATE "rounds" r SET "codingDurationSeconds" = r."durationSeconds"
WHERE r."durationSeconds" IS NOT NULL AND EXISTS (
  SELECT 1 FROM "round_challenges" rc
  JOIN "challenges" c ON c."id" = rc."challengeId"
  WHERE rc."roundId" = r."id" AND c."type" = 'CODING'
);

UPDATE "rounds" r SET "debuggingDurationSeconds" = r."durationSeconds"
WHERE r."durationSeconds" IS NOT NULL AND EXISTS (
  SELECT 1 FROM "round_challenges" rc
  JOIN "challenges" c ON c."id" = rc."challengeId"
  WHERE rc."roundId" = r."id" AND c."type" = 'DEBUGGING'
);

-- Each clock now belongs to one part.
ALTER TABLE "round_attempts" ADD COLUMN "segment" "ChallengeType";

-- An existing attempt covered the whole round, so there is no honest answer for
-- which part it was. It is assigned to the kind the round holds most of, ties
-- broken alphabetically so the result is the same however the rows are read.
-- This affects clocks already running on mixed rounds: the other parts read as
-- unstarted, which is the state that lets a participant start them.
UPDATE "round_attempts" ra SET "segment" = dominant."type"
FROM (
  SELECT rc."roundId" AS round_id,
         c."type"     AS "type",
         row_number() OVER (
           PARTITION BY rc."roundId" ORDER BY count(*) DESC, c."type" ASC
         ) AS rn
  FROM "round_challenges" rc
  JOIN "challenges" c ON c."id" = rc."challengeId"
  GROUP BY rc."roundId", c."type"
) AS dominant
WHERE dominant.round_id = ra."roundId" AND dominant.rn = 1;

-- An attempt on a round with no challenges at all has no part to belong to and
-- nothing to submit against. Dropped rather than given an invented segment.
DELETE FROM "round_attempts" WHERE "segment" IS NULL;

ALTER TABLE "round_attempts" ALTER COLUMN "segment" SET NOT NULL;

DROP INDEX "round_attempts_roundId_userId_key";
CREATE UNIQUE INDEX "round_attempts_roundId_userId_segment_key"
  ON "round_attempts"("roundId", "userId", "segment");
CREATE INDEX "round_attempts_roundId_userId_idx"
  ON "round_attempts"("roundId", "userId");

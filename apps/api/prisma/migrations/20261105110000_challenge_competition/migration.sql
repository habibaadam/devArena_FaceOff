-- Which competition a challenge was authored for.
--
-- The library is a single flat list today, so an imported batch of thirty
-- questions lands among everything else with nothing to say where it came from.
-- An organizer importing the Face-Off's official bank needs to find it again.
--
-- Ownership for organisation, NOT a restriction on use. A round in another
-- competition may still attach the challenge: the library is deliberately
-- shared, which is why MCQAttempt is unique on (userId, roundId, questionId)
-- rather than on the question alone. Enforcing ownership would break reuse that
-- the schema was built for.
--
-- NULL means the shared library, which is every existing challenge.
--
-- SET NULL rather than CASCADE: deleting a competition must not destroy
-- questions that other rounds may already have used.

ALTER TABLE "challenges" ADD COLUMN "competitionId" UUID;

ALTER TABLE "challenges"
  ADD CONSTRAINT "challenges_competitionId_fkey"
  FOREIGN KEY ("competitionId") REFERENCES "competitions"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "challenges_competitionId_type_idx" ON "challenges"("competitionId", "type");

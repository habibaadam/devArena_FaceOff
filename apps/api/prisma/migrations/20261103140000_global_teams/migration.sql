-- Teams belong to the platform, not to a competition.
--
-- `teams.competitionId` meant "Nexus" in one competition and "Nexus" in the
-- next were two unrelated rows with two rosters. Combined with the service's
-- one-team-at-a-time rule, somebody already in a team could not take part in a
-- second competition at all: creating a team was refused because they had one,
-- and the one they had belonged to the wrong competition. The error even said
-- so -- "Leave that team before joining another" -- which is not something a
-- participant should have to do to enter a new season.
--
-- A team now takes part in a competition when one of its members enrols. That
-- is derived from `competition_participants` rather than stored, so there is no
-- join table that can fall out of step with enrolment.

-- 1. One team per person becomes a database rule, so refuse rather than guess.
--
-- Applying it when somebody is in two teams would mean deleting one of their
-- memberships, and which one to delete is not a migration's decision. The
-- fix is to have them leave a team, or to delete the row deliberately:
--   DELETE FROM team_members WHERE id = '<the membership to drop>';
DO $$
DECLARE multi integer;
BEGIN
  SELECT count(*) INTO multi
  FROM (
    SELECT "userId" FROM "team_members" GROUP BY "userId" HAVING count(*) > 1
  ) AS duplicated;

  IF multi > 0 THEN
    RAISE EXCEPTION
      'global_teams: % user(s) belong to more than one team, which this migration cannot resolve without deleting a membership. Resolve them first (see the comment above this check), then re-run.',
      multi;
  END IF;
END $$;

-- 2. Team names become unique platform-wide, so rename the collisions.
--
-- Two competitions each holding a "Nexus" is the expected case, not an error,
-- and a rename is recoverable where a failed migration leaves the operator
-- stuck. The earliest team of each name keeps it; the rest gain a short slice
-- of their own id, which is unique by construction.
UPDATE "teams" AS t
SET "name" = t."name" || ' ' || left(replace(t."id"::text, '-', ''), 8)
WHERE EXISTS (
  SELECT 1 FROM "teams" AS other
  WHERE other."name" = t."name"
    AND (other."createdAt", other."id") < (t."createdAt", t."id")
);

-- 3. Swap the uniqueness rules over.
DROP INDEX "teams_competitionId_name_key";
DROP INDEX "teams_competitionId_idx";
CREATE UNIQUE INDEX "teams_name_key" ON "teams"("name");

-- The plain index on userId is subsumed by the unique one.
DROP INDEX "team_members_competitionId_userId_key";
DROP INDEX "team_members_userId_idx";
CREATE UNIQUE INDEX "team_members_userId_key" ON "team_members"("userId");

DROP INDEX "team_join_requests_competitionId_userId_status_idx";
CREATE INDEX "team_join_requests_userId_status_idx" ON "team_join_requests"("userId", "status");

-- 4. Drop the columns.
--
-- `team_members.competitionId` and `team_join_requests.competitionId` were
-- denormalised copies with no foreign key of their own, so only `teams` has a
-- constraint to drop first.
ALTER TABLE "teams" DROP CONSTRAINT "teams_competitionId_fkey";
ALTER TABLE "teams" DROP COLUMN "competitionId";
ALTER TABLE "team_members" DROP COLUMN "competitionId";
ALTER TABLE "team_join_requests" DROP COLUMN "competitionId";

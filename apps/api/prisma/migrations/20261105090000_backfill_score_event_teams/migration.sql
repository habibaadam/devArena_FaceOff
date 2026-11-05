-- Attribute team-round scores that were recorded with no team.
--
-- `ScoreEvent.teamId` is written at score time from the submitter's team. While
-- teams were scoped to a competition, that lookup was
-- `teamMember(competitionId, userId)` -- so somebody whose team belonged to a
-- DIFFERENT competition matched nothing, and their score was recorded with
-- teamId NULL even on a TEAM round. The team board sums that column, so those
-- teams read as 0 solved and 0%.
--
-- The lookup is fixed (a team carries across competitions, so it is keyed on
-- the user alone), but the column is a frozen denormalisation: it is what keeps
-- a finished competition's standings from moving when somebody changes team.
-- Fixing forward therefore leaves the existing rows wrong, and they need
-- repairing here.
--
-- Only TEAM and HYBRID rounds. An INDIVIDUAL round's events are NULL on
-- purpose -- `ScoringService.record` writes no team for them -- and filling
-- those in would put personal practice into team standings.
--
-- Only rows that are still NULL, so an event already attributed is never
-- reassigned. A member who has since left their team matches nothing and stays
-- NULL, which is the honest answer: nothing records which team they played for.

UPDATE "score_events" se
SET "teamId" = tm."teamId"
FROM "team_members" tm, "rounds" r
WHERE tm."userId" = se."userId"
  AND r."id" = se."roundId"
  AND r."participationMode" <> 'INDIVIDUAL'
  AND se."teamId" IS NULL;

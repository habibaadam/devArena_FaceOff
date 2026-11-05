-- Undo the part of 20261105090000_backfill_score_event_teams that attributed a
-- score to a team which did not exist when the score was earned.
--
-- That migration joined `team_members` on `userId` alone, with nothing tying
-- the team to the competition or to the era. `TeamMember.userId` is unique, so
-- every person has exactly one CURRENT team -- and the UPDATE therefore stamped
-- that team onto every null-team event on a TEAM or HYBRID round in EVERY
-- competition, COMPLETED and ARCHIVED ones included.
--
-- Its own header states the rule it then broke: `ScoreEvent.teamId` is a frozen
-- denormalisation, and the reason it is frozen is so a finished competition's
-- standings cannot move. Backfilling into a finished competition moves them,
-- using a roster from after the fact.
--
-- The condition here is the provable one rather than the competition's state: a
-- team created after the score was recorded cannot have earned it, whatever the
-- competition is doing now. It can never remove an attribution that was
-- legitimately timed, which a state-based rule would -- a team that scored
-- correctly in a competition that has since completed is attributed rightly and
-- must be left alone.
--
-- On the database this was written against the two rules select the same rows:
--
--   team post-dates the score        8 events, 2 teams, 1 competition
--   in a finished competition        8 events, 2 teams, 1 competition
--   finished AND team existed then   0 events
--
-- The affected competition is an ARCHIVED "Software Engineering Face-Off:
-- Season 1", scored 2026-09-07 by teams created on 2026-09-19 and 2026-10-09.
--
-- What stays wrong, honestly: an event whose team DID exist at the time but
-- whose roster has changed since is indistinguishable from a correct one.
-- Nothing records historical membership, so nothing can tell them apart. Going
-- forward the write path attributes at score time and the question does not
-- arise.

UPDATE "score_events" se
SET "teamId" = NULL
FROM "teams" t
WHERE t."id" = se."teamId"
  AND t."createdAt" > se."createdAt";

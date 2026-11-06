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
-- PROVABLE: a team created after the score cannot have earned it. This handles
-- the part that is not provable -- a team that existed at the time but whose
-- roster has changed since is indistinguishable from a correct attribution, and
-- no query can tell them apart because nothing records historical membership.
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
-- On the database this was written against: 8 rows, 2 teams, 1 competition
-- (an ARCHIVED "Software Engineering Face-Off: Season 1").

UPDATE "score_events" se
SET "teamId" = NULL
FROM "competitions" c
WHERE c."id" = se."competitionId"
  AND se."teamId" IS NOT NULL
  AND c."state" IN ('COMPLETED', 'ARCHIVED');

-- Who the global_teams migration will refuse, and the context to decide.
--
-- 20261103140000_global_teams makes one-team-per-person a database rule and
-- RAISEs rather than guessing when somebody holds two memberships: choosing
-- which to delete is not a migration's decision. This query is how the operator
-- makes it.
--
-- Teams used to be scoped per competition, so anyone who entered two
-- competitions has two memberships BY DESIGN. Expect rows here on any database
-- that ran competitions before the global-teams change.
--
-- READ ONLY. It selects. The resolution is a DELETE the operator runs
-- deliberately, one membership at a time -- see infra/DEPLOY-RUNBOOK.md.
--
-- The score count is the deciding column: the team somebody actually competed
-- for is the one carrying their score events. A membership with scores against
-- it is the one to keep.

SELECT
  tm."userId",
  p."displayName"                                              AS who,
  t.id                                                         AS team_id,
  t.name                                                       AS team_name,
  t."createdAt"::date                                          AS team_created,
  (SELECT count(*) FROM team_members m WHERE m."teamId" = t.id) AS team_size,
  (SELECT count(*) FROM score_events se
     WHERE se."teamId" = t.id AND se."userId" = tm."userId")    AS their_scores_for_this_team,
  tm.id                                                        AS membership_id
FROM team_members tm
JOIN teams t ON t.id = tm."teamId"
LEFT JOIN profiles p ON p."userId" = tm."userId"
WHERE tm."userId" IN (
  SELECT "userId" FROM team_members GROUP BY "userId" HAVING count(*) > 1
)
ORDER BY tm."userId", their_scores_for_this_team DESC, t."createdAt";

-- How many members of a team may attempt each challenge of a given kind.
--
-- `Competition.maxTeamSize` was the only control for team-size fairness, and it
-- is a blunt one: it decides how many people a team may have rather than how
-- many shots they get. A team of five had five chances to guess each multiple
-- choice question where a team of two had two.
--
-- Counted in PEOPLE, per challenge. `attemptLimit` already counts a single
-- person's submissions, so counting submissions here as well would charge a
-- member twice. Per challenge rather than per part, so a coding cap of 1 means
-- each problem has one solver and three problems can be split between three
-- people -- capping the part would force one member to do all of them.
--
-- NULL means uncapped, which is how every existing round behaves.

ALTER TABLE "rounds" ADD COLUMN "mcqTeamAttempts" INTEGER;
ALTER TABLE "rounds" ADD COLUMN "codingTeamAttempts" INTEGER;
ALTER TABLE "rounds" ADD COLUMN "debuggingTeamAttempts" INTEGER;

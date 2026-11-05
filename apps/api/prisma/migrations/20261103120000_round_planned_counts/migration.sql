-- What an organizer says a round will hold, per kind of challenge.
--
-- `rounds.type` was dropped so a round can mix formats. That left the create
-- form with nothing to go on: it cannot derive the round's shape from its
-- challenges, because at creation there are none, so it could neither filter
-- the challenge picker nor decide whether to ask about allowed languages.
--
-- These three columns answer that and nothing else. NULL means the kind is not
-- part of the round; a number is the target count. No constraint ties them to
-- `round_challenges` -- enforcing them would be `rounds.type` again, one column
-- per kind instead of one for all three.
--
-- Nullable with no default, so every existing round reads as "unplanned" and
-- the picker falls back to offering all three kinds.

ALTER TABLE "rounds" ADD COLUMN "plannedMcqCount" INTEGER;
ALTER TABLE "rounds" ADD COLUMN "plannedCodingCount" INTEGER;
ALTER TABLE "rounds" ADD COLUMN "plannedDebuggingCount" INTEGER;

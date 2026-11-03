-- Which competition the platform leads with.
--
-- Every "the competition" surface took the first LIVE row the query returned,
-- which the public list orders by name. A second season going live could
-- therefore take over the landing page by being named earlier in the alphabet,
-- and an organizer's only lever was to rename it.
--
-- Ordering only: nothing reads this to decide visibility, so featuring a DRAFT
-- competition still shows nobody anything.
--
-- No partial unique index enforcing "at most one". Prisma cannot express one,
-- so it would read as permanent schema drift; setFeatured() clears the others
-- in the same transaction instead, and every reader takes the first match
-- rather than assuming exactly one.

ALTER TABLE "competitions" ADD COLUMN "featured" BOOLEAN NOT NULL DEFAULT false;

-- An index because the public list now orders by it on every landing-page poll.
CREATE INDEX "competitions_featured_idx" ON "competitions" ("featured");

-- Cover art for a competition, shown behind the dashboard hero.
--
-- Nullable with no default and no backfill: existing competitions simply have
-- no cover, and every surface that reads it already has to handle that, because
-- a competition is created long before its artwork exists.
ALTER TABLE "competitions" ADD COLUMN "coverUrl" TEXT;

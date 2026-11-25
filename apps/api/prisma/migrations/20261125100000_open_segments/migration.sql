-- Several parts of a round can now be open at once, so the single `activeSegment`
-- becomes a list. Existing values are carried over before the old column goes.

-- AlterTable
ALTER TABLE "rounds" ADD COLUMN     "openSegments" "ChallengeType"[] DEFAULT ARRAY[]::"ChallengeType"[];

UPDATE "rounds" SET "openSegments" = ARRAY["activeSegment"] WHERE "activeSegment" IS NOT NULL;

-- AlterTable
ALTER TABLE "rounds" DROP COLUMN "activeSegment";

-- AlterTable
ALTER TABLE "rounds" ADD COLUMN     "partsOrdered" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "activeSegment" "ChallengeType";

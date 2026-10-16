-- AlterTable
ALTER TABLE "rounds" ADD COLUMN     "accumulatedPauseMs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "difficulty" "Difficulty",
ADD COLUMN     "durationSeconds" INTEGER,
ADD COLUMN     "pausedAt" TIMESTAMP(3);

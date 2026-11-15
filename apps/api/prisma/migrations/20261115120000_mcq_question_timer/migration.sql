-- AlterTable
ALTER TABLE "rounds" ADD COLUMN     "mcqLateCapPercent" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "mcqQuestionSeconds" INTEGER;

-- AlterTable
ALTER TABLE "mcq_attempts" ADD COLUMN     "elapsedMs" INTEGER,
ADD COLUMN     "late" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "mcq_question_opens" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "roundId" UUID NOT NULL,
    "challengeId" UUID NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcq_question_opens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mcq_question_opens_roundId_idx" ON "mcq_question_opens"("roundId");

-- CreateIndex
CREATE UNIQUE INDEX "mcq_question_opens_userId_roundId_challengeId_key" ON "mcq_question_opens"("userId", "roundId", "challengeId");

-- AddForeignKey
ALTER TABLE "mcq_question_opens" ADD CONSTRAINT "mcq_question_opens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mcq_question_opens" ADD CONSTRAINT "mcq_question_opens_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "rounds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

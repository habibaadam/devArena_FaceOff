-- CreateTable
CREATE TABLE "challenge_run_stats" (
    "id" UUID NOT NULL,
    "roundId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "challengeId" UUID NOT NULL,
    "bestPassed" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "runs" INTEGER NOT NULL DEFAULT 1,
    "lastRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "challenge_run_stats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "challenge_run_stats_roundId_userId_challengeId_key" ON "challenge_run_stats"("roundId", "userId", "challengeId");

-- CreateIndex
CREATE INDEX "challenge_run_stats_roundId_challengeId_idx" ON "challenge_run_stats"("roundId", "challengeId");

-- AddForeignKey
ALTER TABLE "challenge_run_stats" ADD CONSTRAINT "challenge_run_stats_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "rounds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challenge_run_stats" ADD CONSTRAINT "challenge_run_stats_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challenge_run_stats" ADD CONSTRAINT "challenge_run_stats_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

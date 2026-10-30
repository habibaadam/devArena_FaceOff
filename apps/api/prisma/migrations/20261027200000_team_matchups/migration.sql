-- CreateTable
CREATE TABLE "matchups" (
    "id" UUID NOT NULL,
    "competitionId" UUID NOT NULL,
    "roundId" UUID,
    "teamAId" UUID NOT NULL,
    "teamBId" UUID NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "matchups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "matchups_competitionId_idx" ON "matchups"("competitionId");

-- CreateIndex
CREATE INDEX "matchups_roundId_idx" ON "matchups"("roundId");

-- CreateIndex
CREATE INDEX "matchups_teamAId_idx" ON "matchups"("teamAId");

-- CreateIndex
CREATE INDEX "matchups_teamBId_idx" ON "matchups"("teamBId");

-- AddForeignKey
ALTER TABLE "matchups" ADD CONSTRAINT "matchups_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "competitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matchups" ADD CONSTRAINT "matchups_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "rounds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matchups" ADD CONSTRAINT "matchups_teamAId_fkey" FOREIGN KEY ("teamAId") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matchups" ADD CONSTRAINT "matchups_teamBId_fkey" FOREIGN KEY ("teamBId") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

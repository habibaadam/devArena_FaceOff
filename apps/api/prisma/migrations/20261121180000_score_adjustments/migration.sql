-- CreateTable
CREATE TABLE "score_adjustments" (
    "id" UUID NOT NULL,
    "competitionId" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "points" DECIMAL(6,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "score_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "score_adjustments_competitionId_teamId_idx" ON "score_adjustments"("competitionId", "teamId");

-- AddForeignKey
ALTER TABLE "score_adjustments" ADD CONSTRAINT "score_adjustments_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "competitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A typo of 50 for 0.5 would wipe out a team's round. Prisma cannot express a
-- check constraint, so it is written here.
ALTER TABLE "score_adjustments" ADD CONSTRAINT "score_adjustments_points_sane"
  CHECK ("points" <> 0 AND "points" BETWEEN -25 AND 25);

-- CreateEnum
CREATE TYPE "IntegrityEventType" AS ENUM ('TAB_HIDDEN', 'WINDOW_BLUR');

-- AlterTable
ALTER TABLE "rounds" ADD COLUMN     "integrityFreeWarnings" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "integrityPenaltyPercent" INTEGER;

-- CreateTable
CREATE TABLE "integrity_events" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "roundId" UUID NOT NULL,
    "competitionId" UUID NOT NULL,
    "type" "IntegrityEventType" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "awayMs" INTEGER,
    "clientEventId" TEXT NOT NULL,
    "waivedAt" TIMESTAMP(3),
    "waivedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integrity_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "integrity_events_roundId_userId_idx" ON "integrity_events"("roundId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "integrity_events_userId_roundId_clientEventId_key" ON "integrity_events"("userId", "roundId", "clientEventId");

-- AddForeignKey
ALTER TABLE "integrity_events" ADD CONSTRAINT "integrity_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrity_events" ADD CONSTRAINT "integrity_events_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "rounds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

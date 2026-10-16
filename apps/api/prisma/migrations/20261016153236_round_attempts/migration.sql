-- CreateTable
CREATE TABLE "round_attempts" (
    "id" UUID NOT NULL,
    "roundId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "round_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "round_attempts_expiresAt_idx" ON "round_attempts"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "round_attempts_roundId_userId_key" ON "round_attempts"("roundId", "userId");

-- AddForeignKey
ALTER TABLE "round_attempts" ADD CONSTRAINT "round_attempts_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "rounds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "round_attempts" ADD CONSTRAINT "round_attempts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

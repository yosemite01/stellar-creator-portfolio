-- Creator reputation snapshots (server/services/reputation.ts).
-- CreateTable
CREATE TABLE "CreatorReputation" (
    "userId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "tier" TEXT NOT NULL,
    "completedBounties" INTEGER NOT NULL DEFAULT 0,
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "averageRating" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "disputesTotal" INTEGER NOT NULL DEFAULT 0,
    "disputesLost" INTEGER NOT NULL DEFAULT 0,
    "totalEarned" INTEGER NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreatorReputation_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "CreatorReputation_score_idx" ON "CreatorReputation"("score" DESC);

-- AddForeignKey
ALTER TABLE "CreatorReputation" ADD CONSTRAINT "CreatorReputation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CreatorReputation" ADD CONSTRAINT "CreatorReputation_score_range" CHECK ("score" BETWEEN 0 AND 100);

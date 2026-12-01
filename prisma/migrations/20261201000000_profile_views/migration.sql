-- Deduplicated portfolio views for creator analytics.
-- CreateTable
CREATE TABLE "ProfileView" (
    "id" TEXT NOT NULL,
    "creatorProfileId" TEXT NOT NULL,
    "viewerHash" TEXT NOT NULL,
    "viewerUserId" TEXT,
    "referrerHost" TEXT,
    "day" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProfileView_creatorProfileId_day_idx" ON "ProfileView"("creatorProfileId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "ProfileView_creatorProfileId_viewerHash_day_key" ON "ProfileView"("creatorProfileId", "viewerHash", "day");

-- AddForeignKey
ALTER TABLE "ProfileView" ADD CONSTRAINT "ProfileView_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;


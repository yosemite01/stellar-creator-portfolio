-- Moderation flag for the leaderboard's anti-gaming filter.
-- Set by the moderation queue when content a user owns is removed.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "flaggedAt" TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS "User_flaggedAt_idx" ON "User"("flaggedAt");

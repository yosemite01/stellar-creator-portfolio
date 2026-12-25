-- Channel switches and quiet hours for NotificationPreference (#1758).
ALTER TABLE "NotificationPreference"
    ADD COLUMN IF NOT EXISTS "pushEnabled" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "smsEnabled" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "quietHoursStart" INTEGER,
    ADD COLUMN IF NOT EXISTS "quietHoursEnd" INTEGER;


-- File uploads made through the Rust API (backend/services/api/src/upload.rs, #1906).
-- Prisma owns the table (#1754, #1986); the Rust service reads and writes rows.
CREATE TABLE IF NOT EXISTS "uploads" (
    "id" UUID NOT NULL,
    "original_name" TEXT NOT NULL,
    "stored_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "category" TEXT NOT NULL,
    "owner_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uploads_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "uploads_category_idx" ON "uploads"("category");
CREATE INDEX IF NOT EXISTS "uploads_owner_id_idx" ON "uploads"("owner_id");

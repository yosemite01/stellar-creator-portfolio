-- Live full-text + trigram search over "Bounty".
--
-- Bounty search read from the bounty_search_view materialized view, but
-- nothing ever refreshed it, so bounties created after the migration never
-- appeared in search results and status/budget filters used stale values.
-- A STORED generated column stays in sync on every write instead; same
-- weights as the view (title + tags A, description + category B).
ALTER TABLE "Bounty"
  ADD COLUMN IF NOT EXISTS "fts" tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('english', coalesce(immutable_array_to_string("tags", ' '), '')), 'A') ||
    setweight(to_tsvector('english', coalesce("description", '')), 'B') ||
    setweight(to_tsvector('english', coalesce("category", '')), 'B')
  ) STORED;

CREATE INDEX IF NOT EXISTS "Bounty_fts_idx" ON "Bounty" USING GIN ("fts");

-- Typo-tolerant title matching (similarity / word_similarity).
CREATE INDEX IF NOT EXISTS "Bounty_title_trgm_idx" ON "Bounty" USING GIN ("title" gin_trgm_ops);

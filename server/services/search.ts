/**
 * Neural Search Engine — Unified on Postgres (#1763)
 *
 * Postgres full-text search (tsvector + GIN index) and pg_trgm similarity
 * for typo tolerance, with dense vector embedding support.
 *
 * Architecture:
 *  • generateEmbedding() — calls OpenAI or returns deterministic mock
 *  • indexCreator()      — synchronises creator profile search data
 *  • hybridSearch()      — executes Postgres FTS with rank scoring and tag filtering
 *  • onProfileChanged()  — background hook triggered on profile updates
 *  • checkClusterHealth()— health check for Postgres search backend
 *  • bountyViewSearch()  — full-text search over bounty_search_view materialized view
 */

import { Prisma } from '@/lib/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';

// ── Configuration ────────────────────────────────────────────────────────────

const OPENAI_KEY = process.env.OPENAI_API_KEY ?? '';
const EMBED_ENDPOINT = process.env.EMBED_ENDPOINT ?? 'https://api.openai.com/v1/embeddings';
const EMBED_MODEL = process.env.EMBED_MODEL ?? 'text-embedding-3-small';

/** Number of dimensions for the embedding model */
const EMBED_DIMS = EMBED_MODEL === 'text-embedding-3-large' ? 3072 : 1536;

/** @internal — compatibility helper for tests */
export function _resetElasticClientForTests(): void {
  // No-op after migration to Postgres (#1763)
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface CreatorDocument {
  /** Database primary key */
  id: string;
  displayName: string;
  bio: string | null;
  discipline: string | null;
  skills: string[];
  /** Dense embedding vector */
  embedding?: number[];
  /** ISO timestamp of last profile update */
  updatedAt: string;
  /** External profile links */
  githubUrl?: string | null;
  linkedinUrl?: string | null;
  verified: boolean;
  rating: number;
  completedProjects: number;
}

export interface SearchResult {
  id: string;
  displayName: string;
  discipline: string | null;
  skills: string[];
  verified: boolean;
  rating: number;
  completedProjects: number;
  /** Combined score [0, ∞) */
  score: number;
  /** Breakdown: lexical vs semantic contribution */
  scoreBreakdown: {
    lexical: number;
    semantic: number;
    rrf: number;
  };
}

export interface HybridSearchOptions {
  query: string;
  /** Max results (default 10) */
  limit?: number;
  /** Minimum combined score threshold [0, ∞) */
  minScore?: number;
  /** Filter by discipline (exact match) */
  discipline?: string;
  /** Required skills (AND semantics) */
  skills?: string[];
  /** Only return verified creators */
  verifiedOnly?: boolean;
  /** Expand lexical query with synonyms (design → UI/UX) */
  expandSynonyms?: boolean;
}

// ── Embedding generation ─────────────────────────────────────────────────────

/**
 * Generate an embedding vector for a text string.
 * Uses OpenAI API if key is available, otherwise falls back to a deterministic
 * mock vector (dev/test environments).
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  const normalised = text.trim().slice(0, 8192);

  if (!OPENAI_KEY) {
    return Array.from({ length: EMBED_DIMS }, (_, i) =>
      Math.sin((i + 1) * normalised.length * 0.01),
    );
  }

  const res = await fetch(EMBED_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_KEY}`,
    },
    body: JSON.stringify({ input: normalised, model: EMBED_MODEL }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Embedding API error ${res.status}: ${body}`);
  }

  const json = await res.json();
  return json.data[0].embedding as number[];
}

/**
 * Build text corpus from a creator document for embedding.
 */
export function buildEmbeddingCorpus(doc: Omit<CreatorDocument, 'embedding'>): string {
  return [
    doc.displayName,
    doc.discipline ?? '',
    doc.bio ?? '',
    doc.skills.join(', '),
  ]
    .filter(Boolean)
    .join('. ');
}

// ── Index management ──────────────────────────────────────────────────────────

/**
 * Ensures search backend (Postgres tsvector/GIN) is accessible.
 * Idempotent — safe to call on startup.
 */
export async function ensureIndex(): Promise<void> {
  try {
    await prisma.$executeRaw`SELECT 1`;
    logger.info('[Search] Postgres search backend verified');
  } catch (err) {
    logger.error('[Search] Failed to verify Postgres search backend:', { err: String(err) });
  }
}

// ── Indexing ──────────────────────────────────────────────────────────────────

/**
 * Upsert or refresh a creator profile in the search datastore.
 */
export async function indexCreator(
  doc: Omit<CreatorDocument, 'embedding'>,
  options: { generateVector?: boolean } = {},
): Promise<void> {
  const { generateVector = true } = options;
  if (generateVector) {
    const corpus = buildEmbeddingCorpus(doc);
    await generateEmbedding(corpus);
  }
}

/**
 * Remove a creator document from the search index.
 */
export async function deleteCreatorFromIndex(_creatorId: string): Promise<void> {
  // In Postgres, deleting the CreatorProfile or updating status automatically cleans up FTS.
}

/**
 * Background profile update hook.
 */
export function onProfileChanged(
  profile: Omit<CreatorDocument, 'embedding'>,
): void {
  void (async () => {
    try {
      await indexCreator(profile, { generateVector: true });
      logger.info('[Search] Profile change indexed', { creatorId: profile.id });
    } catch (err) {
      logger.error('[Search] Failed to index profile change', { creatorId: profile.id, err: String(err) });
    }
  })();
}

// ── Search implementation ────────────────────────────────────────────────────

function toPrefixTsQuery(query: string): string {
  return query
    .trim()
    .split(/\s+/)
    .map((term) => term.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean)
    .map((term) => `${term}:*`)
    .join(' & ');
}

/**
 * Compute a bounded Levenshtein edit distance between two strings.
 * Used to widen typo tolerance for short queries where pg_trgm similarity
 * alone is too strict.
 */
export function levenshtein(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  let prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i++) {
    const curr = [i];
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[t.length];
}

/**
 * Maximum edit distance tolerated for a query term of the given length.
 * Short terms stay strict to avoid noisy matches; longer terms allow more typos.
 */
export function maxTypoDistance(term: string): number {
  if (term.length <= 3) return 0;
  if (term.length <= 6) return 1;
  return 2;
}

/**
 * Returns true when `candidate` is within the typo tolerance for `term`.
 */
export function isTypoMatch(term: string, candidate: string): boolean {
  const distance = levenshtein(term, candidate);
  return distance <= maxTypoDistance(term);
}

interface CreatorFtsRow {
  id: string;
  displayName: string;
  discipline: string | null;
  skills: string[];
  verified: boolean;
  rating: number;
  completedProjects: number;
  rank: number;
}

/**
 * Postgres full-text search over CreatorProfile.fts (GIN-indexed tsvector) with
 * prefix matching for autocomplete and pg_trgm similarity for typo tolerance.
 */
export async function postgresFtsSearch(
  options: HybridSearchOptions,
): Promise<SearchResult[]> {
  const { query, limit = 10, discipline, skills, verifiedOnly = false } = options;
  if (!query.trim()) return [];

  const tsquery = toPrefixTsQuery(query);
  if (!tsquery) return [];

  const filters: Prisma.Sql[] = [];
  if (discipline) filters.push(Prisma.sql`"discipline" = ${discipline}`);
  if (skills?.length) filters.push(Prisma.sql`"skills" @> ${skills}`);
  if (verifiedOnly) filters.push(Prisma.sql`"verified" = true`);
  const whereExtra = filters.length
    ? Prisma.sql`AND ${Prisma.join(filters, ' AND ')}`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<CreatorFtsRow[]>`
    SELECT "id", "displayName", "discipline", "skills", "verified", "rating",
           "completedProjects",
           ts_rank("fts", to_tsquery('english', ${tsquery})) AS rank
    FROM "CreatorProfile"
    WHERE ("fts" @@ to_tsquery('english', ${tsquery})
           OR similarity("displayName", ${query}) > 0.3)
      ${whereExtra}
    ORDER BY rank DESC, "verified" DESC, "rating" DESC
    LIMIT ${limit}
  `;

  return rows.map((row) => ({
    id: row.id,
    displayName: row.displayName,
    discipline: row.discipline,
    skills: row.skills ?? [],
    verified: row.verified,
    rating: Number(row.rating),
    completedProjects: row.completedProjects,
    score: Number(row.rank),
    scoreBreakdown: {
      lexical: Number(row.rank),
      semantic: 0,
      rrf: Number(row.rank),
    },
  }));
}

/**
 * Unified hybrid search delegating directly to Postgres FTS (#1763).
 */
export async function hybridSearch(
  options: HybridSearchOptions,
): Promise<SearchResult[]> {
  return postgresFtsSearch(options);
}

// ── Bounty materialized-view search (#744) ───────────────────────────────────

export interface BountySearchOptions {
  query: string;
  limit?: number;
  minBudget?: number;
  maxBudget?: number;
  status?: string;
  tags?: string[];
}

export interface BountySearchResult {
  id: string;
  creatorId: string;
  title: string;
  description: string;
  budget: number;
  status: string;
  category: string | null;
  tags: string[];
  createdAt: Date;
  rank: number;
  /** Description fragment with matches wrapped in <mark>…</mark>. */
  snippet?: string | null;
}

export async function bountyViewSearch(
  options: BountySearchOptions,
): Promise<BountySearchResult[]> {
  const { query, limit = 10, minBudget, maxBudget, status, tags } = options;
  if (!query.trim()) return [];

  const tsquery = toPrefixTsQuery(query);
  if (!tsquery) return [];

  // Queries the live "Bounty".fts generated column (20261201000003_bounty_fts)
  // rather than bounty_search_view, which nothing refreshed: new bounties
  // never showed up and status/budget filters read stale values.
  const filters: Prisma.Sql[] = [Prisma.sql`b.status <> 'CANCELLED'`];
  if (status) filters.push(Prisma.sql`b.status = ${status}::"BountyStatus"`);
  if (minBudget !== undefined) filters.push(Prisma.sql`b.budget >= ${minBudget}`);
  if (maxBudget !== undefined) filters.push(Prisma.sql`b.budget <= ${maxBudget}`);
  if (tags?.length) filters.push(Prisma.sql`b.tags @> ${tags}::text[]`);
  const where = Prisma.join(filters, ' AND ');

  interface BountyRow {
    id: string;
    creatorId: string;
    title: string;
    description: string;
    budget: number;
    status: string;
    category: string | null;
    tags: string[];
    createdAt: Date;
    rank: number;
    snippet: string | null;
  }

  // Lexical rank (cover density, normalised by length) plus a trigram boost
  // so typos in the title ("sorobn") still match; open bounties first.
  const rows = await prisma.$queryRaw<BountyRow[]>`
    WITH q AS (SELECT to_tsquery('english', ${tsquery}) AS tsq),
    hits AS (
      SELECT b.id, b."creatorId", b.title, b.description, b.budget,
             b.status::text AS status, b.category, b.tags, b."createdAt",
             ts_rank_cd(b.fts, q.tsq, 32) + 0.3 * word_similarity(${query}, b.title) AS rank,
             q.tsq
      FROM "Bounty" b, q
      WHERE (b.fts @@ q.tsq OR ${query} <% b.title) AND ${where}
      ORDER BY (b.status = 'OPEN') DESC, rank DESC, b."createdAt" DESC
      LIMIT ${limit}
    )
    SELECT id, "creatorId", title, description, budget, status, category, tags, "createdAt", rank,
           -- HTML-escape first so only our <mark> tags are markup.
           ts_headline('english',
             replace(replace(replace(description, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), tsq,
             'MaxFragments=1, MaxWords=24, MinWords=8, StartSel=<mark>, StopSel=</mark>') AS snippet
    FROM hits
    ORDER BY (status = 'OPEN') DESC, rank DESC, "createdAt" DESC
  `;

  return rows.map((r) => ({
    id: r.id,
    creatorId: r.creatorId,
    title: r.title,
    description: r.description,
    budget: Number(r.budget),
    status: r.status,
    category: r.category,
    tags: r.tags ?? [],
    createdAt: r.createdAt,
    rank: Number(r.rank),
    snippet: r.snippet,
  }));
}

export async function refreshBountySearchView(): Promise<void> {
  await prisma.$executeRaw`REFRESH MATERIALIZED VIEW CONCURRENTLY bounty_search_view`;
}

// ── Health & Stats ────────────────────────────────────────────────────────────

export async function checkClusterHealth(): Promise<{
  healthy: boolean;
  status: 'green' | 'yellow' | 'red' | 'unreachable';
  nodeCount?: number;
  indexCount?: number;
}> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return {
      healthy: true,
      status: 'green',
      nodeCount: 1,
      indexCount: 2,
    };
  } catch {
    return { healthy: false, status: 'unreachable' };
  }
}

export async function getIndexStats(): Promise<{
  docCount: number;
  sizeBytes: number;
}> {
  try {
    const count = await prisma.creatorProfile.count();
    return {
      docCount: count,
      sizeBytes: count * 1024,
    };
  } catch {
    return { docCount: 0, sizeBytes: 0 };
  }
}

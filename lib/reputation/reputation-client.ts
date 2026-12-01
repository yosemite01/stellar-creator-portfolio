/**
 * GET /api/creators/:id/reputation (public). Returns null when the creator
 * isn't in the database (seed/demo profiles), the endpoint is missing, or
 * the network fails; the profile then shows the locally derived score.
 */

export type ServerReputationTier = 'new' | 'rising' | 'trusted' | 'top';

export interface ServerReputation {
  creatorId: string;
  score: number;
  tier: ServerReputationTier | string;
  completedBounties: number;
  reviewCount: number;
  averageRating: number | null;
  disputesTotal: number;
  disputesLost: number;
  computedAt: string;
  components: { quality: number; volume: number; reliability: number };
}

type Fetch = typeof fetch;

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const unit = (v: unknown) => Math.max(0, Math.min(1, num(v)));

export function parseServerReputation(body: unknown): ServerReputation | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (typeof b.creatorId !== 'string' || typeof b.score !== 'number') return null;
  const c = (b.components && typeof b.components === 'object' ? b.components : {}) as Record<string, unknown>;
  return {
    creatorId: b.creatorId,
    score: Math.round(Math.max(0, Math.min(100, b.score))),
    tier: typeof b.tier === 'string' ? b.tier : 'new',
    completedBounties: num(b.completedBounties),
    reviewCount: num(b.reviewCount),
    averageRating: typeof b.averageRating === 'number' ? b.averageRating : null,
    disputesTotal: num(b.disputesTotal),
    disputesLost: num(b.disputesLost),
    computedAt: typeof b.computedAt === 'string' ? b.computedAt : '',
    components: { quality: unit(c.quality), volume: unit(c.volume), reliability: unit(c.reliability) },
  };
}

export async function fetchServerReputation(
  creatorId: string,
  fetchImpl: Fetch = (...a) => fetch(...a),
): Promise<ServerReputation | null> {
  try {
    const res = await fetchImpl(`/api/creators/${encodeURIComponent(creatorId)}/reputation`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return parseServerReputation(await res.json());
  } catch {
    return null;
  }
}

export const SERVER_TIER_LABEL: Record<string, string> = {
  new: 'New',
  rising: 'Rising',
  trusted: 'Trusted',
  top: 'Top',
};

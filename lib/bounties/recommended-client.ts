/**
 * Client for the server-side bounty recommendations (see NOTES):
 *   GET  /api/bounties/recommended?limit=N         (session; 404 without a creator profile)
 *   POST /api/bounties/recommended/feedback        { bountyId, helpful, score? }
 *
 * `fetchServerRecommendations` never throws: it returns null whenever the
 * server can't help (signed out, no creator profile, endpoint missing,
 * network error) so the board falls back to client-side skill matching.
 */

export interface ServerRecommendation {
  bounty: {
    id: string;
    title: string;
    budget: number;
    deadline: string | null;
    category: string | null;
    tags: string[];
    difficulty: string | null;
    applicationCount?: number;
    createdAt?: string;
  };
  score: number;
  reasons: string[];
  matchedSkills: string[];
}

type Fetch = typeof fetch;

function isRecommendation(x: unknown): x is ServerRecommendation {
  if (!x || typeof x !== 'object') return false;
  const r = x as Record<string, unknown>;
  const b = r.bounty as Record<string, unknown> | undefined;
  return (
    !!b &&
    typeof b.id === 'string' &&
    typeof b.title === 'string' &&
    typeof b.budget === 'number' &&
    typeof r.score === 'number' &&
    Array.isArray(r.reasons)
  );
}

export async function fetchServerRecommendations(
  limit = 3,
  fetchImpl: Fetch = (...a) => fetch(...a),
): Promise<ServerRecommendation[] | null> {
  try {
    const res = await fetchImpl(`/api/bounties/recommended?limit=${Math.min(Math.max(1, limit), 20)}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { recommendations?: unknown };
    if (!Array.isArray(body.recommendations)) return null;
    return body.recommendations.filter(isRecommendation).map((r) => ({
      ...r,
      bounty: { ...r.bounty, tags: Array.isArray(r.bounty.tags) ? r.bounty.tags : [] },
      matchedSkills: Array.isArray(r.matchedSkills) ? r.matchedSkills : [],
      reasons: r.reasons.filter((x): x is string => typeof x === 'string'),
    }));
  } catch {
    return null;
  }
}

/** Record whether a recommendation was useful. `helpful:false` hides it server-side. */
export async function sendRecommendationFeedback(
  bountyId: string,
  helpful: boolean,
  score?: number,
  fetchImpl: Fetch = (...a) => fetch(...a),
): Promise<boolean> {
  try {
    const res = await fetchImpl('/api/bounties/recommended/feedback', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ bountyId, helpful, ...(score !== undefined ? { score: Math.round(score) } : {}) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

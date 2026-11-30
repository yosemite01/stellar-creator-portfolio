import { describe, expect, it, vi } from 'vitest';
import { fetchServerRecommendations, sendRecommendationFeedback } from './recommended-client';

const rec = {
  bounty: { id: 'b1', title: 'Logo', budget: 900, deadline: null, category: 'Brand', tags: ['Figma'], difficulty: 'BEGINNER' },
  score: 82,
  reasons: ['Matches 3 of your skills'],
  matchedSkills: ['Figma'],
  components: {},
};

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('fetchServerRecommendations', () => {
  it('returns validated recommendations', async () => {
    const f = vi.fn().mockResolvedValue(ok({ strategy: 'x', recommendations: [rec, { junk: true }] }));
    const out = await fetchServerRecommendations(3, f);
    expect(out).toHaveLength(1);
    expect(out![0].bounty.id).toBe('b1');
    expect(f.mock.calls[0][0]).toBe('/api/bounties/recommended?limit=3');
  });

  it('returns null when signed out, without a profile, on bad JSON or network errors', async () => {
    expect(await fetchServerRecommendations(3, vi.fn().mockResolvedValue(new Response('', { status: 401 })))).toBeNull();
    expect(await fetchServerRecommendations(3, vi.fn().mockResolvedValue(new Response('{"error":"x"}', { status: 404 })))).toBeNull();
    expect(await fetchServerRecommendations(3, vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })))).toBeNull();
    expect(await fetchServerRecommendations(3, vi.fn().mockRejectedValue(new TypeError('offline')))).toBeNull();
  });

  it('clamps the limit', async () => {
    const f = vi.fn().mockResolvedValue(ok({ recommendations: [] }));
    await fetchServerRecommendations(99, f);
    expect(f.mock.calls[0][0]).toBe('/api/bounties/recommended?limit=20');
  });
});

describe('sendRecommendationFeedback', () => {
  it('posts the feedback body', async () => {
    const f = vi.fn().mockResolvedValue(new Response('{}', { status: 201 }));
    expect(await sendRecommendationFeedback('b1', false, 81.6, f)).toBe(true);
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ bountyId: 'b1', helpful: false, score: 82 });
  });

  it('reports failure without throwing', async () => {
    expect(await sendRecommendationFeedback('b1', true, undefined, vi.fn().mockRejectedValue(new Error('x')))).toBe(false);
  });
});

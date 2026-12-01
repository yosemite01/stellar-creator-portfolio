import { describe, expect, it, vi } from 'vitest';
import { fetchServerReputation, parseServerReputation } from './reputation-client';

const body = {
  creatorId: 'c1',
  userId: 'u1',
  displayName: 'Ada',
  score: 83.6,
  tier: 'trusted',
  completedBounties: 12,
  reviewCount: 9,
  averageRating: 4.7,
  disputesTotal: 1,
  disputesLost: 0,
  computedAt: '2026-01-01T00:00:00Z',
  components: { quality: 0.9, volume: 1.4, reliability: -1 },
};

describe('parseServerReputation', () => {
  it('rounds the score and clamps components to 0..1', () => {
    expect(parseServerReputation(body)).toMatchObject({
      score: 84,
      tier: 'trusted',
      components: { quality: 0.9, volume: 1, reliability: 0 },
    });
  });

  it('rejects malformed bodies', () => {
    expect(parseServerReputation({ score: 1 })).toBeNull();
    expect(parseServerReputation('x')).toBeNull();
  });
});

describe('fetchServerReputation', () => {
  it('encodes the id and parses the response', async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
    expect((await fetchServerReputation('a/b', f))?.creatorId).toBe('c1');
    expect(f.mock.calls[0][0]).toBe('/api/creators/a%2Fb/reputation');
  });

  it('returns null on 404, bad JSON or network errors', async () => {
    expect(await fetchServerReputation('x', vi.fn().mockResolvedValue(new Response('{"error":"nf"}', { status: 404 })))).toBeNull();
    expect(await fetchServerReputation('x', vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })))).toBeNull();
    expect(await fetchServerReputation('x', vi.fn().mockRejectedValue(new Error('offline')))).toBeNull();
  });
});

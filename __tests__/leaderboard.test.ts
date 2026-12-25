import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockRevalidateTag = vi.fn();

vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));

import {
  LEADERBOARD_CACHE_TAG,
  getLeaderboard,
  revalidateLeaderboardCache,
} from '@/server/services/reputation';

function makeDb(rows: unknown[] = []) {
  const findMany = vi.fn().mockResolvedValue(rows);
  return { db: { creatorReputation: { findMany } } as never, findMany };
}

describe('leaderboard anti-gaming and caching (#1991)', () => {
  beforeEach(() => mockRevalidateTag.mockReset());

  it('excludes suspended and flagged accounts in the query', async () => {
    const { db, findMany } = makeDb();
    await getLeaderboard(db);
    const where = findMany.mock.calls[0][0].where;
    expect(where.user).toMatchObject({ is: { suspendedAt: null, flaggedAt: null } });
    expect(where.tier).toEqual({ not: 'new' });
  });

  it('applies deterministic tie-break ordering', async () => {
    const { db, findMany } = makeDb();
    await getLeaderboard(db);
    expect(findMany.mock.calls[0][0].orderBy).toEqual([
      { score: 'desc' },
      { completedBounties: 'desc' },
      { reviewCount: 'desc' },
      { userId: 'asc' },
    ]);
  });

  it('clamps the limit and ranks rows in order', async () => {
    const row = (userId: string) => ({
      userId,
      score: 90,
      tier: 'top',
      completedBounties: 1,
      reviewCount: 1,
      averageRating: 5,
      user: { creatorProfile: null },
    });
    const { db, findMany } = makeDb([row('a'), row('b')]);
    const entries = await getLeaderboard(db, { limit: 1000 });
    expect(findMany.mock.calls[0][0].take).toBe(100);
    expect(entries.map((e) => [e.rank, e.userId])).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
  });

  it('revalidates the leaderboard cache tag', () => {
    revalidateLeaderboardCache();
    expect(mockRevalidateTag).toHaveBeenCalledWith(LEADERBOARD_CACHE_TAG, 'max');
  });
});

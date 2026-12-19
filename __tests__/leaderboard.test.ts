import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockFindMany = vi.fn();
const mockRevalidateTag = vi.fn();

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
    },
  },
}));

vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));

import {
  LEADERBOARD_CACHE_TAG,
  getLeaderboard,
  revalidateLeaderboardCache,
  sortLeaderboardEntries,
} from '@/server/services/reputation';

describe('leaderboard anti-gaming and caching', () => {
  beforeEach(() => {
    mockFindMany.mockReset();
    mockRevalidateTag.mockReset();
  });

  it('excludes flagged users from leaderboard results', async () => {
    mockFindMany.mockResolvedValue([
      { id: 'u1', username: 'alice', reputationScore: 100, flagged: false },
      { id: 'u2', username: 'mallory', reputationScore: 999, flagged: true },
      { id: 'u3', username: 'bob', reputationScore: 50, flagged: false },
    ]);

    const entries = await getLeaderboard();

    expect(entries.map((e) => e.id)).toEqual(['u1', 'u3']);
    expect(entries.some((e) => e.id === 'u2')).toBe(false);
  });

  it('applies deterministic tie-break rules for equal scores', () => {
    const entries = [
      { id: 'u3', username: 'carol', reputationScore: 100, flagged: false },
      { id: 'u1', username: 'alice', reputationScore: 100, flagged: false },
      { id: 'u2', username: 'bob', reputationScore: 100, flagged: false },
    ];

    const sorted = sortLeaderboardEntries(entries);

    expect(sorted.map((e) => e.id)).toEqual(['u1', 'u2', 'u3']);
  });

  it('revalidates the leaderboard cache tag', () => {
    revalidateLeaderboardCache();

    expect(mockRevalidateTag).toHaveBeenCalledWith(LEADERBOARD_CACHE_TAG);
  });
});

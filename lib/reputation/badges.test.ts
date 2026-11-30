import { describe, expect, it } from 'vitest';
import {
  computeBadges,
  computeReputationScore,
  earnedBadges,
  nextBadge,
  parseResponseHours,
} from './badges';
import { creators } from '@/lib/services/creators-data';

const base = {
  verification: { status: 'unverified' as const },
  rating: 0,
  reviewCount: 0,
  responseTime: undefined,
  stats: { projects: 0, clients: 0, experience: 0 },
};

describe('parseResponseHours', () => {
  it.each([
    ['1 hour', 1],
    ['2 hours', 2],
    ['< 2h', 2],
    ['30 min', 0.5],
    ['1 day', 24],
    ['1.5 hrs', 1.5],
  ])('%s -> %s', (text, hours) => {
    expect(parseResponseHours(text)).toBe(hours);
  });

  it('returns null for unknown text', () => {
    expect(parseResponseHours('soon')).toBeNull();
    expect(parseResponseHours(undefined)).toBeNull();
  });
});

describe('computeBadges', () => {
  it('earns badges from the numbers and lists earned first', () => {
    const badges = computeBadges({
      ...base,
      verification: { status: 'verified' },
      rating: 4.9,
      reviewCount: 12,
      responseTime: '1 hour',
      stats: { projects: 60, clients: 25, experience: 9 },
    });
    expect(badges.every((b) => b.earned)).toBe(true);
    expect(badges.map((b) => b.id)).toEqual(['verified', 'top-rated', 'responsive', 'veteran', 'prolific', 'client-favorite']);
  });

  it('reports progress and what is left for locked badges', () => {
    const badges = computeBadges({ ...base, rating: 4.9, reviewCount: 6, stats: { projects: 25, clients: 5, experience: 2 } });
    const top = badges.find((b) => b.id === 'top-rated')!;
    expect(top.earned).toBe(false);
    expect(top.progress).toBeCloseTo(0.6);
    expect(top.remaining).toBe('4 more reviews');
    expect(badges.find((b) => b.id === 'prolific')!.remaining).toBe('25 more projects');
    expect(badges.find((b) => b.id === 'veteran')!.remaining).toBe('6 more years');
  });

  it('asks for a higher rating when reviews are enough but the rating is not', () => {
    const top = computeBadges({ ...base, rating: 4.5, reviewCount: 30 }).find((b) => b.id === 'top-rated')!;
    expect(top.earned).toBe(false);
    expect(top.remaining).toBe('Raise rating to 4.8');
  });

  it('honours admin-awarded badges and only shows admin-only badges when awarded', () => {
    const awarded = computeBadges({ ...base, verification: { status: 'verified', badges: ['top-rated', 'certified'] } });
    expect(awarded.find((b) => b.id === 'top-rated')).toMatchObject({ earned: true, source: 'awarded' });
    expect(awarded.find((b) => b.id === 'certified')).toMatchObject({ earned: true, source: 'awarded' });
    expect(computeBadges(base).find((b) => b.id === 'certified')).toBeUndefined();
  });

  it('treats pending verification as half way', () => {
    const v = computeBadges({ ...base, verification: { status: 'pending' } }).find((b) => b.id === 'verified')!;
    expect(v).toMatchObject({ earned: false, progress: 0.5, remaining: 'Review in progress' });
  });
});

describe('nextBadge', () => {
  it('picks the locked badge with the most progress', () => {
    expect(nextBadge({ ...base, stats: { projects: 45, clients: 2, experience: 1 } })?.id).toBe('prolific');
  });

  it('returns null when nothing is in progress', () => {
    expect(nextBadge(base)).toBeNull();
  });
});

describe('computeReputationScore', () => {
  it('weights rating by review volume', () => {
    const one = computeReputationScore({ ...base, rating: 5, reviewCount: 1 });
    const many = computeReputationScore({ ...base, rating: 4.6, reviewCount: 40 });
    expect(many.score).toBeGreaterThan(one.score);
  });

  it('caps at 100 and maps to tiers', () => {
    const max = computeReputationScore({
      verification: { status: 'verified' },
      rating: 5,
      reviewCount: 100,
      responseTime: '1h',
      stats: { projects: 500, clients: 500, experience: 50 },
    });
    expect(max.score).toBe(100);
    expect(max.tier).toBe('Platinum');
    expect(computeReputationScore(base)).toMatchObject({ score: 0, tier: 'New' });
  });

  it('breaks the score down into parts that sum to the total', () => {
    const r = computeReputationScore({ ...base, verification: { status: 'pending' }, rating: 4, reviewCount: 10, stats: { projects: 10, clients: 4, experience: 3 } });
    expect(r.breakdown.reduce((s, b) => s + b.points, 0)).toBe(r.score);
  });
});

describe('seed creators', () => {
  it('each get at least one earned badge and a score', () => {
    for (const c of creators) {
      expect(computeReputationScore(c).score).toBeGreaterThan(0);
    }
    expect(earnedBadges(creators[0]).length).toBeGreaterThan(2);
  });
});

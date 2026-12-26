import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { computeReputationScore } from '@/server/services/reputation';

const base = { completedBounties: 0, reviewCount: 0, ratingSum: 0, disputesTotal: 0, disputesLost: 0, totalEarned: 0 };

describe('computeReputationScore', () => {
  it('marks creators with no history as new', () => {
    const r = computeReputationScore(base);
    expect(r.tier).toBe('new');
    expect(r.averageRating).toBe(0);
    expect(r.score).toBeGreaterThan(0);
  });

  it('does not let one perfect review beat a long strong record', () => {
    const one = computeReputationScore({ ...base, completedBounties: 1, reviewCount: 1, ratingSum: 5 });
    const many = computeReputationScore({ ...base, completedBounties: 40, reviewCount: 40, ratingSum: 40 * 4.8 });
    expect(many.score).toBeGreaterThan(one.score);
    expect(many.tier).toBe('top');
  });

  it('penalises lost disputes', () => {
    const clean = computeReputationScore({ ...base, completedBounties: 10, reviewCount: 10, ratingSum: 45 });
    const lost = computeReputationScore({ ...base, completedBounties: 10, reviewCount: 10, ratingSum: 45, disputesTotal: 3, disputesLost: 3 });
    expect(lost.score).toBeLessThan(clean.score);
    expect(lost.components.reliability).toBeLessThan(1);
  });

  it('stays within 0-100 for extreme inputs', () => {
    const hi = computeReputationScore({ ...base, completedBounties: 10_000, reviewCount: 10_000, ratingSum: 50_000 });
    const lo = computeReputationScore({ ...base, completedBounties: 1, reviewCount: 500, ratingSum: 500, disputesLost: 500 });
    expect(hi.score).toBe(100);
    expect(lo.score).toBeGreaterThanOrEqual(0);
    expect(lo.tier).toBe('rising');
  });
});

const { getServerSession } = vi.hoisted(() => ({ getServerSession: vi.fn() }));
vi.mock('@/lib/auth/auth', () => ({ getServerSession }));
const { suspended } = vi.hoisted(() => ({ suspended: { value: false } }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      // requireActor re-checks the account: mirror the mocked session.
      findUnique: vi.fn(async () => {
        const s = await getServerSession();
        return s?.user ? { role: s.user.role ?? 'USER', suspendedAt: suspended.value ? new Date() : null } : null;
      }),
    },
  },
}));
const svc = vi.hoisted(() => ({ findCreator: vi.fn(), refreshCreatorReputation: vi.fn() }));
vi.mock('@/server/services/reputation', async (orig) => ({
  ...(await orig<typeof import('@/server/services/reputation')>()),
  ...svc,
}));

import { GET } from '@/app/api/creators/[id]/reputation/route';

describe('GET /api/creators/:id/reputation', () => {
  const call = (id: string) =>
    GET(new NextRequest(`http://localhost/api/creators/${id}/reputation`), { params: Promise.resolve({ id }) });

  beforeEach(() => {
    vi.clearAllMocks();
    svc.findCreator.mockResolvedValue({ id: 'cp1', userId: 'u1', displayName: 'Ada' });
    svc.refreshCreatorReputation.mockResolvedValue({ score: 70, tier: 'trusted', totalEarned: 12345 });
  });

  it('rejects malformed ids and unknown creators', async () => {
    expect((await call('bad id!')).status).toBe(400);
    svc.findCreator.mockResolvedValue(null);
    expect((await call('nope')).status).toBe(404);
  });

  it('hides earnings from the public', async () => {
    getServerSession.mockResolvedValue(null);
    const body = await (await call('cp1')).json();
    expect(body).toMatchObject({ score: 70, tier: 'trusted', creatorId: 'cp1' });
    expect(body.totalEarned).toBeUndefined();
  });

  it('shows earnings to the creator', async () => {
    getServerSession.mockResolvedValue({ user: { id: 'u1' } });
    const res = await call('cp1');
    expect((await res.json()).totalEarned).toBe(12345);
    expect(res.headers.get('cache-control')).toContain('no-store');
  });
});

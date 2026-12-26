import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { buildCanonicalizer } from '@/server/services/bounty-recommendations';

describe('buildCanonicalizer', () => {
  it('maps taxonomy aliases and admin synonyms onto canonical names', () => {
    const canon = buildCanonicalizer([{ skillId: 'rust', synonym: 'Rustacean' }]);
    expect(canon('ts')).toBe('TypeScript');
    expect(canon(' ReactJS ')).toBe('React');
    expect(canon('rustacean')).toBe('Rust');
    expect(canon('Basket weaving')).toBe('Basket weaving');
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
const svc = vi.hoisted(() => ({ recommendBountiesForUser: vi.fn(), recordRecommendationFeedback: vi.fn() }));
vi.mock('@/server/services/bounty-recommendations', async (orig) => ({
  ...(await orig<typeof import('@/server/services/bounty-recommendations')>()),
  ...svc,
}));

import { GET } from '@/app/api/bounties/recommended/route';
import { POST } from '@/app/api/bounties/recommended/feedback/route';

describe('recommendation routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getServerSession.mockResolvedValue({ user: { id: 'u1' } });
  });

  it('require a session', async () => {
    getServerSession.mockResolvedValue(null);
    expect((await GET(new NextRequest('http://l/api/bounties/recommended'))).status).toBe(401);
  });

  it('clamp the limit', async () => {
    svc.recommendBountiesForUser.mockResolvedValue({ recommendations: [] });
    await GET(new NextRequest('http://l/api/bounties/recommended?limit=5000'));
    expect(svc.recommendBountiesForUser.mock.calls[0][2]).toEqual({ limit: 50 });
  });

  it('validate feedback', async () => {
    const post = (b: unknown) =>
      POST(new NextRequest('http://l/x', { method: 'POST', body: JSON.stringify(b) }));
    expect((await post({ bountyId: 'b1' })).status).toBe(400);
    svc.recordRecommendationFeedback.mockResolvedValue({ id: 'f1' });
    expect((await post({ bountyId: 'b1', helpful: false })).status).toBe(201);
  });
});

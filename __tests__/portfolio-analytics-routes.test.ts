import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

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
const svc = vi.hoisted(() => ({ recordProfileView: vi.fn(), getPortfolioAnalytics: vi.fn() }));
vi.mock('@/server/services/portfolio-analytics', () => svc);

import { POST } from '@/app/api/creators/[id]/views/route';
import { GET } from '@/app/api/creators/me/analytics/route';

beforeEach(() => {
  vi.clearAllMocks();
  getServerSession.mockResolvedValue(null);
});

describe('portfolio analytics routes', () => {
  const view = (id: string, init: RequestInit = {}) =>
    POST(new NextRequest(`https://app.test/api/creators/${id}/views`, { method: 'POST', ...init }), {
      params: Promise.resolve({ id }),
    });

  it('records a view with the first forwarded ip and returns 202', async () => {
    svc.recordProfileView.mockResolvedValue({ counted: false, reason: 'duplicate' });
    const res = await view('cp1', {
      headers: { 'x-forwarded-for': '198.51.100.1, 10.0.0.1', 'user-agent': 'UA' },
      body: JSON.stringify({ referrer: 'https://x.com/a' }),
    });
    expect(res.status).toBe(202);
    expect(svc.recordProfileView.mock.calls[0][1]).toMatchObject({
      creatorId: 'cp1', ip: '198.51.100.1', userAgent: 'UA', referrer: 'https://x.com/a', viewerUserId: null,
    });
  });

  it('rejects malformed ids', async () => {
    expect((await view('../etc')).status).toBe(400);
  });

  it('requires a session for analytics and clamps days', async () => {
    expect((await GET(new NextRequest('http://l/api/creators/me/analytics'))).status).toBe(401);
    getServerSession.mockResolvedValue({ user: { id: 'u1' } });
    svc.getPortfolioAnalytics.mockResolvedValue({ views: {} });
    await GET(new NextRequest('http://l/api/creators/me/analytics?days=9999'));
    expect(svc.getPortfolioAnalytics.mock.calls[0].slice(1)).toEqual(['u1', 365]);
  });
});

describe('referrerHost', () => {
  it('drops same-site and invalid referrers', async () => {
    const actual = await vi.importActual<typeof import('@/server/services/portfolio-analytics')>(
      '@/server/services/portfolio-analytics',
    );
    expect(actual.referrerHost('https://www.dribbble.com/x', 'app.test')).toBe('dribbble.com');
    expect(actual.referrerHost('https://app.test/creators', 'app.test')).toBeNull();
    expect(actual.referrerHost('not a url')).toBeNull();
  });
});

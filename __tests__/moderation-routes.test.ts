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
const svc = vi.hoisted(() => ({ createReport: vi.fn(), getModerationQueue: vi.fn(), resolveReports: vi.fn() }));
vi.mock('@/server/services/moderation', async (orig) => ({
  ...(await orig<typeof import('@/server/services/moderation')>()),
  ...svc,
}));

import { POST as REPORT } from '@/app/api/moderation/reports/route';
import { GET as QUEUE } from '@/app/api/admin/moderation/route';
import { POST as RESOLVE } from '@/app/api/admin/moderation/resolve/route';

const post = (body: unknown) => new NextRequest('http://l/x', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  getServerSession.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
});

describe('moderation routes', () => {
  it('reports need a session and a valid body', async () => {
    expect((await REPORT(post({ targetType: 'bounty', targetId: 'b', reason: 'weird' }))).status).toBe(400);
    expect((await REPORT(post({ targetType: 'bounty', targetId: 'b', reason: 'other' }))).status).toBe(400);
    svc.createReport.mockResolvedValue({ reported: true });
    expect((await REPORT(post({ targetType: 'bounty', targetId: 'b', reason: 'scam' }))).status).toBe(201);
    getServerSession.mockResolvedValue(null);
    expect((await REPORT(post({ targetType: 'bounty', targetId: 'b', reason: 'scam' }))).status).toBe(401);
  });

  it('the queue and resolution are admin only', async () => {
    expect((await QUEUE(new NextRequest('http://l/api/admin/moderation'))).status).toBe(403);
    expect((await RESOLVE(post({ targetType: 'bounty', targetId: 'b', action: 'remove', note: 'spam' }))).status).toBe(403);
    expect(svc.getModerationQueue).not.toHaveBeenCalled();
    expect(svc.resolveReports).not.toHaveBeenCalled();
  });

  it('admins get the queue with sanitized filters', async () => {
    getServerSession.mockResolvedValue({ user: { id: 'a1', role: 'ADMIN' } });
    svc.getModerationQueue.mockResolvedValue({ items: [] });
    await QUEUE(new NextRequest('http://l/api/admin/moderation?status=bogus&targetType=user&limit=999'));
    expect(svc.getModerationQueue.mock.calls[0][1]).toEqual({ status: 'open', targetType: null, page: 1, limit: 100 });
  });
});

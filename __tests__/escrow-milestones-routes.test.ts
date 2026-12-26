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

const svc = vi.hoisted(() => ({
  setMilestonePlan: vi.fn(),
  getEscrowMilestones: vi.fn(),
  releaseMilestone: vi.fn(),
  disputeMilestone: vi.fn(),
}));
vi.mock('@/server/services/escrow-milestones', async (orig) => ({
  ...(await orig<typeof import('@/server/services/escrow-milestones')>()),
  ...svc,
}));

import { GET, PUT } from '@/app/api/escrows/[id]/milestones/route';
import { POST as RELEASE } from '@/app/api/escrows/[id]/milestones/[milestoneId]/release/route';
import { POST as DISPUTE } from '@/app/api/escrows/[id]/milestones/[milestoneId]/dispute/route';
import { MilestoneError } from '@/server/services/escrow-milestones';

const ctx = { params: Promise.resolve({ id: 'e1', milestoneId: 'm1' }) };
const req = (body?: unknown) =>
  new NextRequest('http://localhost/api/escrows/e1/milestones', {
    method: 'POST',
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  getServerSession.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
});

describe('escrow milestone routes', () => {
  it('require a session', async () => {
    getServerSession.mockResolvedValue(null);
    expect((await GET(req(), ctx)).status).toBe(401);
    expect((await RELEASE(req(), ctx)).status).toBe(401);
    expect(svc.getEscrowMilestones).not.toHaveBeenCalled();
  });

  it('refuse suspended accounts even with a valid session', async () => {
    suspended.value = true;
    try {
      const res = await RELEASE(req(), ctx);
      expect(res.status).toBe(403);
      expect(svc.releaseMilestone).not.toHaveBeenCalled();
    } finally {
      suspended.value = false;
    }
  });

  it('validate the plan body', async () => {
    expect((await PUT(req('{nope'), ctx)).status).toBe(400);
    expect((await PUT(req({ milestones: [] }), ctx)).status).toBe(400);
    expect((await PUT(req({ milestones: [{ title: 'a', amount: -5 }] }), ctx)).status).toBe(400);
    expect(svc.setMilestonePlan).not.toHaveBeenCalled();
  });

  it('passes the caller to the service and maps its errors', async () => {
    svc.setMilestonePlan.mockResolvedValue({ escrow: {}, milestones: [] });
    const ok = await PUT(req({ milestones: [{ title: 'a', amount: 5 }] }), ctx);
    expect(ok.status).toBe(200);
    expect(svc.setMilestonePlan.mock.calls[0][2]).toEqual({ id: 'u1', role: 'USER' });

    svc.releaseMilestone.mockRejectedValue(new MilestoneError(409, 'Milestone is released'));
    const res = await RELEASE(req(), ctx);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Milestone is released' });
  });

  it('requires a meaningful dispute reason', async () => {
    expect((await DISPUTE(req({ reason: 'bad' }), ctx)).status).toBe(400);
    svc.disputeMilestone.mockResolvedValue({ dispute: { id: 'd1' }, escrow: {}, milestones: [] });
    expect((await DISPUTE(req({ reason: 'work was never delivered' }), ctx)).status).toBe(201);
  });

  it('hides unexpected errors', async () => {
    svc.getEscrowMilestones.mockRejectedValue(new Error('connection string postgres://secret'));
    const res = await GET(req(), ctx);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
  });
});

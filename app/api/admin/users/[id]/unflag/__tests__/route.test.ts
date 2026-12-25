import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }));
vi.mock('@/lib/auth/config', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));
vi.mock('@/server/services/permissions', () => ({ canSuspendUser: vi.fn() }));
vi.mock('@/lib/auth/admin-auth', () => ({ requireStepUpAuthentication: vi.fn() }));

import { getServerSession } from 'next-auth';
import { prisma } from '@/lib/prisma';
import { canSuspendUser } from '@/server/services/permissions';
import { requireStepUpAuthentication } from '@/lib/auth/admin-auth';
import { StepUpRequiredError } from '@/lib/auth/step-up';
import { POST } from '../route';

const m = <T>(f: T) => f as unknown as ReturnType<typeof vi.fn>;
const call = () =>
  POST(new NextRequest('http://localhost:3000/api/admin/users/u1/unflag', { method: 'POST' }), {
    params: Promise.resolve({ id: 'u1' }),
  });

describe('POST /api/admin/users/[id]/unflag', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m(getServerSession).mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } });
    m(canSuspendUser).mockResolvedValue(true);
    m(requireStepUpAuthentication).mockResolvedValue(undefined);
  });

  it('401s without a session', async () => {
    m(getServerSession).mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it('403s without moderation permission', async () => {
    m(canSuspendUser).mockResolvedValue(false);
    expect((await call()).status).toBe(403);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('403s with STEP_UP_REQUIRED and changes nothing without a step-up', async () => {
    m(requireStepUpAuthentication).mockRejectedValue(new StepUpRequiredError('ACCOUNT_SUSPENSION', 'missing'));
    const res = await call();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('STEP_UP_REQUIRED');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('409s when the user is not flagged', async () => {
    m(prisma.user.findUnique).mockResolvedValue({ flaggedAt: null });
    expect((await call()).status).toBe(409);
  });

  it('clears the flag and writes an audit entry', async () => {
    m(prisma.user.findUnique).mockResolvedValue({ flaggedAt: new Date('2026-12-20T00:00:00Z') });
    const res = await call();
    expect(res.status).toBe(200);
    expect(requireStepUpAuthentication).toHaveBeenCalledWith('admin-1', 'ACCOUNT_SUSPENSION');
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { flaggedAt: null } });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: 'admin-1', resource: 'user', action: 'unflag', resourceId: 'u1' }),
      }),
    );
  });
});

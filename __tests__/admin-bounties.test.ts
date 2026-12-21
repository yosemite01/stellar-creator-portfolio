/**
 * Tests for server/services/admin-bounties.ts (#1913)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { listAdminBounties, moderateBounty } from '@/server/services/admin-bounties';

function makeDb() {
  const db: any = {
    bounty: {
      findUnique: vi.fn().mockResolvedValue({ id: 'b1', title: 'Logo', status: 'OPEN' }),
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'b1', title: 'Logo', budget: 800, status: 'OPEN', category: 'Design',
          createdAt: new Date('2026-03-01T00:00:00Z'), creator: { name: 'Marcus' }, _count: { applications: 3 },
        },
      ]),
      count: vi.fn().mockResolvedValue(1),
      update: vi.fn().mockResolvedValue({}),
    },
    moderationReport: {
      findMany: vi.fn().mockResolvedValue([{ targetId: 'b1', reason: 'scam', details: 'Pay first' }]),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  return db;
}

describe('admin bounties service', () => {
  let db: ReturnType<typeof makeDb>;
  beforeEach(() => { db = makeDb(); });

  it('lists real bounties and marks ones with open reports as flagged', async () => {
    const res = await listAdminBounties(db, {});
    expect(res.items[0]).toMatchObject({ id: 'b1', status: 'flagged', postedBy: 'Marcus', applicants: 3 });
    expect(res.flaggedCount).toBe(1);
  });

  it('rejects non-admin actors with 403', async () => {
    await expect(moderateBounty(db, { id: 'u1', role: 'CLIENT' }, 'b1', { action: 'flag' }))
      .rejects.toMatchObject({ status: 403 });
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('persists a flag as a moderation report and audits it', async () => {
    await moderateBounty(db, { id: 'admin', role: 'ADMIN' }, 'b1', { action: 'flag', note: 'check terms' });
    expect(db.moderationReport.createMany).toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'admin.flag', resourceId: 'b1' }) }),
    );
  });

  it('delete cancels the bounty in the database', async () => {
    await moderateBounty(db, { id: 'admin', role: 'ADMIN' }, 'b1', { action: 'delete' });
    expect(db.bounty.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'b1' }, data: expect.objectContaining({ status: 'CANCELLED' }) }),
    );
  });

  it('returns 404 for unknown bounty', async () => {
    db.bounty.findUnique.mockResolvedValue(null);
    await expect(moderateBounty(db, { id: 'admin', role: 'ADMIN' }, 'nope', { action: 'approve' }))
      .rejects.toMatchObject({ status: 404 });
  });
});

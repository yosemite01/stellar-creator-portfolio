import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/lib/generated/prisma/client';
import { NextRequest } from 'next/server';
import {
  disputeMilestone,
  getEscrowMilestones,
  releaseMilestone,
  resolveMilestoneDispute,
  setMilestonePlan,
  submitMilestone,
} from '@/server/services/escrow-milestones';

const url = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/test_db';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

const client = { id: 'ms-client' };
const creator = { id: 'ms-creator' };
const admin = { id: 'ms-admin', role: 'ADMIN' };
let live = false;

async function newEscrow(amount = 1000) {
  return db.escrow.create({ data: { clientId: client.id, creatorId: creator.id, amount } });
}

async function reset() {
  await db.dispute.deleteMany({ where: { clientId: client.id } });
  await db.escrow.deleteMany({ where: { clientId: client.id } });
  await db.transaction.deleteMany({ where: { userId: { in: [client.id, creator.id] } } });
  await db.balance.deleteMany({ where: { userId: { in: [client.id, creator.id] } } });
}

beforeAll(async () => {
  try {
    await db.$queryRaw`SELECT 1 FROM "EscrowMilestone" LIMIT 1`;
    live = true;
  } catch {
    console.warn('[escrow-milestones] no migrated test database; skipping');
  }
});
afterAll(async () => {
  if (live) await reset();
  await db.$disconnect();
});
beforeEach(async () => {
  if (live) await reset();
});

const plan = { milestones: [{ title: 'Design', amount: 400 }, { title: 'Build', amount: 600 }] };

describe('escrow milestones (Postgres)', () => {
  it('rejects plans that do not sum to the escrow amount, and non-clients', async () => {
    if (!live) return;
    const e = await newEscrow();
    await expect(
      setMilestonePlan(db, e.id, client, { milestones: [{ title: 'x', amount: 999 }] }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(setMilestonePlan(db, e.id, creator, plan)).rejects.toMatchObject({ status: 403 });
    await expect(getEscrowMilestones(db, e.id, { id: 'stranger' })).rejects.toMatchObject({ status: 403 });
  });

  it('releases milestones one by one and closes the escrow at the end', async () => {
    if (!live) return;
    const e = await newEscrow();
    const { milestones } = await setMilestonePlan(db, e.id, client, plan);
    await expect(submitMilestone(db, e.id, milestones[0].id, client)).rejects.toMatchObject({ status: 403 });
    await submitMilestone(db, e.id, milestones[0].id, creator, 'done');

    const after1 = await releaseMilestone(db, e.id, milestones[0].id, client);
    expect(after1.escrow).toMatchObject({ releasedAmount: 400, heldAmount: 600, status: 'active' });
    // Replays never pay twice.
    await expect(releaseMilestone(db, e.id, milestones[0].id, client)).rejects.toMatchObject({ status: 409 });
    // The plan is locked once money has moved.
    await expect(setMilestonePlan(db, e.id, client, plan)).rejects.toMatchObject({ status: 409 });

    const after2 = await releaseMilestone(db, e.id, milestones[1].id, client);
    expect(after2.escrow).toMatchObject({ releasedAmount: 1000, heldAmount: 0, status: 'released' });
    const bal = await db.balance.findUnique({ where: { userId: creator.id } });
    expect(bal?.available).toBe(1000);
  });

  it('pays a contested milestone exactly once under concurrent releases', async () => {
    if (!live) return;
    const e = await newEscrow();
    const { milestones } = await setMilestonePlan(db, e.id, client, plan);
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => releaseMilestone(db, e.id, milestones[0].id, client)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const bal = await db.balance.findUnique({ where: { userId: creator.id } });
    expect(bal?.available).toBe(400);
  });

  it('disputes a milestone and lets an admin split it', async () => {
    if (!live) return;
    const e = await newEscrow();
    const { milestones } = await setMilestonePlan(db, e.id, client, plan);
    const { dispute } = await disputeMilestone(db, e.id, milestones[1].id, creator, 'client went silent');
    expect(dispute.milestoneId).toBe(milestones[1].id);
    await expect(releaseMilestone(db, e.id, milestones[1].id, client)).rejects.toMatchObject({ status: 409 });
    // The other milestone is still releasable.
    await releaseMilestone(db, e.id, milestones[0].id, client);

    await expect(
      resolveMilestoneDispute(db, dispute.id, client, { outcome: 'refund' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      resolveMilestoneDispute(db, dispute.id, admin, { outcome: 'split', creatorAmount: 601 }),
    ).rejects.toMatchObject({ status: 400 });
    const res = await resolveMilestoneDispute(db, dispute.id, admin, { outcome: 'split', creatorAmount: 250 });
    expect(res).toMatchObject({ creatorAmount: 250, clientAmount: 350, outcome: 'split' });

    const final = await getEscrowMilestones(db, e.id, admin);
    expect(final.escrow).toMatchObject({ releasedAmount: 650, refundedAmount: 350, status: 'released' });
    expect((await db.balance.findUnique({ where: { userId: client.id } }))?.available).toBe(350);
    await expect(
      resolveMilestoneDispute(db, dispute.id, admin, { outcome: 'release' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('auto-splits a milestone dispute once its deadline passes', async () => {
    if (!live) return;
    const e = await newEscrow(1001);
    const { milestones } = await setMilestonePlan(db, e.id, client, {
      milestones: [{ title: 'only', amount: 1001 }],
    });
    const { dispute } = await disputeMilestone(db, e.id, milestones[0].id, client, 'deliverable is broken');
    await db.dispute.update({ where: { id: dispute.id }, data: { deadline: new Date(Date.now() - 1000) } });

    vi.resetModules();
    vi.doMock('@/lib/prisma', () => ({ prisma: db }));
    process.env.CRON_SECRET = 'cron-test-secret';
    const { POST } = await import('@/app/api/admin/cron/dispute-deadlines/route');
    const res = await POST(
      new NextRequest('http://localhost/api/admin/cron/dispute-deadlines', {
        method: 'POST',
        headers: { 'x-cron-secret': 'cron-test-secret' },
      }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).resolvedIds).toContain(dispute.id);
    const final = await getEscrowMilestones(db, e.id, admin);
    expect(final.milestones[0]).toMatchObject({ status: 'split', releasedAmount: 500, refundedAmount: 501 });
    expect(final.escrow.status).toBe('released');
    vi.doUnmock('@/lib/prisma');
  });
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/lib/generated/prisma/client';
import { listApplicationsForBounty, reviewApplication } from '@/server/services/bounty-applications';
import { getEscrowMilestones, releaseMilestone } from '@/server/services/escrow-milestones';

const url = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/test_db';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const P = 'app-it-';
let live = false;

async function cleanup() {
  await db.escrow.deleteMany({ where: { clientId: { startsWith: P } } });
  await db.transaction.deleteMany({ where: { userId: { startsWith: P } } });
  await db.balance.deleteMany({ where: { userId: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { startsWith: P } } });
}

beforeAll(async () => {
  try {
    await db.$queryRaw`SELECT 1 FROM "EscrowMilestone" LIMIT 1`;
    live = true;
    await cleanup();
  } catch {
    console.warn('[applications] no migrated test database; skipping');
  }
});
afterAll(async () => {
  if (live) await cleanup();
  await db.$disconnect();
});

describe('application review (Postgres)', () => {
  it('accept opens an escrow, rejects the rest, and payment completes the bounty', async () => {
    if (!live) return;
    const owner = { id: `${P}owner` };
    const [a, b, c] = [`${P}a`, `${P}b`, `${P}c`];
    for (const id of [owner.id, a, b, c]) await db.user.create({ data: { id } });
    const bounty = await db.bounty.create({
      data: { creatorId: owner.id, title: 'T', description: 'D', budget: 900, deadline: new Date(Date.now() + 86_400_000) },
    });
    const apps = await Promise.all(
      [a, b, c].map((applicantId, i) =>
        db.bountyApplication.create({
          data: { bountyId: bounty.id, applicantId, proposal: 'p', proposedBudget: 800 + i, timeline: 5 },
        }),
      ),
    );

    await expect(listApplicationsForBounty(db, bounty.id, { id: a })).rejects.toMatchObject({ status: 403 });
    expect(await listApplicationsForBounty(db, bounty.id, owner)).toHaveLength(3);
    await expect(reviewApplication(db, bounty.id, apps[0].id, { id: a }, 'accept')).rejects.toMatchObject({ status: 403 });

    await reviewApplication(db, bounty.id, apps[2].id, { id: c }, 'withdraw');
    const out = await reviewApplication(db, bounty.id, apps[0].id, owner, 'accept');
    expect(out.autoRejectedApplicantIds).toEqual([b]);
    expect(out.bounty.status).toBe('IN_PROGRESS');
    await expect(reviewApplication(db, bounty.id, apps[1].id, owner, 'accept')).rejects.toMatchObject({ status: 409 });

    const statuses = await db.bountyApplication.findMany({ where: { bountyId: bounty.id }, orderBy: { applicantId: 'asc' } });
    expect(statuses.map((s) => s.status)).toEqual(['ACCEPTED', 'REJECTED', 'WITHDRAWN']);

    const { escrow, milestones } = await getEscrowMilestones(db, out.escrowId!, owner);
    expect(escrow).toMatchObject({ amount: 800, clientId: owner.id, creatorId: a, bountyId: bounty.id });
    expect(milestones).toHaveLength(1);

    await releaseMilestone(db, escrow.id, milestones[0].id, owner);
    const done = await db.bounty.findUnique({ where: { id: bounty.id } });
    expect(done?.status).toBe('COMPLETED');
  });
});

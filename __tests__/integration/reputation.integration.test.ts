import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// The Next.js data cache only exists inside the Next runtime; outside it
// `unstable_cache` throws "incrementalCache missing". Run the loader directly.
vi.mock('next/cache', () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/lib/generated/prisma/client';
import { getLeaderboard, refreshAllReputations, refreshCreatorReputation } from '@/server/services/reputation';

const url = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/test_db';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const P = 'rep-it-';
let live = false;

async function cleanup() {
  await db.dispute.deleteMany({ where: { creatorId: { startsWith: P } } });
  await db.transaction.deleteMany({ where: { userId: { startsWith: P } } });
  await db.review.deleteMany({ where: { reviewerId: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { startsWith: P } } });
}

beforeAll(async () => {
  try {
    await db.$queryRaw`SELECT 1 FROM "CreatorReputation" LIMIT 1`;
    live = true;
    await cleanup();
  } catch {
    console.warn('[reputation] no migrated test database; skipping');
  }
});
afterAll(async () => {
  if (live) await cleanup();
  await db.$disconnect();
});

async function creator(n: string, discipline = 'Design') {
  const user = await db.user.create({ data: { id: `${P}${n}`, email: `${P}${n}@x.test` } });
  const profile = await db.creatorProfile.create({ data: { userId: user.id, displayName: n, discipline } });
  return { id: profile.id, userId: user.id };
}

describe('reputation (Postgres)', () => {
  it('derives the score from bounties, reviews, disputes and payouts', async () => {
    if (!live) return;
    const client = await db.user.create({ data: { id: `${P}client`, email: `${P}client@x.test` } });
    const strong = await creator('strong');
    const weak = await creator('weak');
    await creator('fresh');

    for (let i = 0; i < 6; i++) {
      const b = await db.bounty.create({
        data: { creatorId: client.id, title: `b${i}`, description: 'd', budget: 100, deadline: new Date(), status: 'COMPLETED' },
      });
      await db.bountyApplication.create({
        data: { bountyId: b.id, applicantId: strong.userId, proposal: 'p', proposedBudget: 100, timeline: 3, status: 'ACCEPTED' },
      });
      await db.review.create({
        data: { creatorId: strong.id, reviewerId: `${P}r${i}`, reviewerName: 'r', rating: 5, title: 't', body: 'b', status: 'APPROVED', bountyId: b.id },
      });
    }
    // Pending reviews do not count.
    await db.review.create({
      data: { creatorId: strong.id, reviewerId: `${P}pending`, reviewerName: 'r', rating: 1, title: 't', body: 'b', status: 'PENDING' },
    });
    await db.transaction.create({ data: { userId: strong.userId, type: 'escrow_milestone_release', amount: 600 } });
    await db.review.create({
      data: { creatorId: weak.id, reviewerId: `${P}w`, reviewerName: 'r', rating: 2, title: 't', body: 'b', status: 'APPROVED' },
    });
    await db.dispute.create({
      data: { escrowId: 'e', creatorId: weak.userId, clientId: client.id, status: 'resolved', reason: 'refund_to_creator' },
    });

    const s = await refreshCreatorReputation(db, strong);
    expect(s).toMatchObject({ completedBounties: 6, reviewCount: 6, averageRating: 5, totalEarned: 600 });
    const w = await refreshCreatorReputation(db, weak);
    expect(w).toMatchObject({ disputesLost: 1, reviewCount: 1 });
    expect(s.score).toBeGreaterThan(w.score);

    const profile = await db.creatorProfile.findUnique({ where: { id: strong.id } });
    expect(profile).toMatchObject({ rating: 5, completedProjects: 6 });

    expect(await refreshAllReputations(db, 2)).toBeGreaterThanOrEqual(3);
    const board = (await getLeaderboard(db, { discipline: 'Design' })).filter((r) => r.userId.startsWith(P));
    expect(board.map((r) => r.displayName)).toEqual(['strong', 'weak']); // 'fresh' is tier new
  });
});

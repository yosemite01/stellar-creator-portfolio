import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/lib/generated/prisma/client';
import { getPortfolioAnalytics, recordProfileView } from '@/server/services/portfolio-analytics';

const url = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/test_db';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const P = 'pa-it-';
let live = false;

async function cleanup() {
  await db.transaction.deleteMany({ where: { userId: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { startsWith: P } } });
}

beforeAll(async () => {
  try {
    await db.$queryRaw`SELECT 1 FROM "ProfileView" LIMIT 1`;
    live = true;
    await cleanup();
  } catch {
    console.warn('[portfolio-analytics] no migrated test database; skipping');
  }
});
afterAll(async () => {
  if (live) await cleanup();
  await db.$disconnect();
});

describe('portfolio analytics (Postgres)', () => {
  it('dedupes views per viewer per day and reports the funnel', async () => {
    if (!live) return;
    const me = await db.user.create({ data: { id: `${P}me` } });
    const client = await db.user.create({ data: { id: `${P}client` } });
    const profile = await db.creatorProfile.create({ data: { userId: me.id, displayName: 'Me' } });
    const now = new Date();
    const yesterday = new Date(now.getTime() - 86_400_000);
    const anon = { creatorId: profile.id, ip: '203.0.113.9', userAgent: 'Mozilla/5.0', referrer: 'https://www.twitter.com/x' };

    expect(await recordProfileView(db, { ...anon, now })).toEqual({ counted: true });
    expect(await recordProfileView(db, { ...anon, now })).toMatchObject({ counted: false, reason: 'duplicate' });
    expect(await recordProfileView(db, { ...anon, now: yesterday })).toEqual({ counted: true });
    expect(await recordProfileView(db, { creatorId: me.id, viewerUserId: client.id, now })).toEqual({ counted: true });
    expect(await recordProfileView(db, { creatorId: profile.id, viewerUserId: me.id, now })).toMatchObject({ reason: 'self' });
    expect(await recordProfileView(db, { ...anon, userAgent: 'Googlebot/2.1', now })).toMatchObject({ reason: 'bot' });
    await expect(recordProfileView(db, { creatorId: 'nope', now })).rejects.toMatchObject({ status: 404 });

    const stored = await db.profileView.findMany({ where: { creatorProfileId: profile.id } });
    expect(stored.every((v) => !v.viewerHash.includes('203.0.113.9'))).toBe(true);

    const future = new Date(now.getTime() + 86_400_000);
    for (const [i, status] of (['ACCEPTED', 'REJECTED', 'PENDING'] as const).entries()) {
      const b = await db.bounty.create({
        data: { creatorId: client.id, title: `b${i}`, description: 'd', budget: 10, deadline: future, status: status === 'ACCEPTED' ? 'COMPLETED' : 'OPEN' },
      });
      await db.bountyApplication.create({ data: { bountyId: b.id, applicantId: me.id, proposal: 'p', proposedBudget: 10, timeline: 1, status } });
    }
    await db.transaction.create({ data: { userId: me.id, type: 'escrow_milestone_release', amount: 250 } });

    const a = await getPortfolioAnalytics(db, me.id, 7, now);
    expect(a.views.daily).toHaveLength(7);
    expect(a.views.total).toBe(3);
    expect(a.views.daily.at(-1)!.views).toBe(2);
    expect(a.views.signedInViewers).toBe(1);
    expect(a.views.topReferrers).toEqual([{ host: 'twitter.com', views: 2 }]);
    expect(a.funnel).toMatchObject({ applications: 3, accepted: 1, rejected: 1, pending: 1, completed: 1, acceptanceRate: 50, earned: 250 });
    await expect(getPortfolioAnalytics(db, client.id)).rejects.toMatchObject({ status: 404 });
  });
});

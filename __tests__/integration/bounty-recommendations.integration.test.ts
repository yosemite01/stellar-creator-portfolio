import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/lib/generated/prisma/client';
import {
  recommendBountiesForUser,
  recordRecommendationFeedback,
} from '@/server/services/bounty-recommendations';

const url = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/test_db';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const P = 'rec-it-';
let live = false;

const cleanup = () => db.user.deleteMany({ where: { id: { startsWith: P } } });

beforeAll(async () => {
  try {
    await db.$queryRaw`SELECT 1 FROM "Bounty" LIMIT 1`;
    live = true;
    await cleanup();
  } catch {
    console.warn('[recommendations] no test database; skipping');
  }
});
afterAll(async () => {
  if (live) await cleanup();
  await db.$disconnect();
});

describe('bounty recommendations (Postgres)', () => {
  it('ranks matching open bounties and honours exclusions', async () => {
    if (!live) return;
    const client = await db.user.create({ data: { id: `${P}client` } });
    const me = await db.user.create({ data: { id: `${P}me` } });
    await db.creatorProfile.create({
      data: { userId: me.id, displayName: 'Me', discipline: 'Development', skills: ['TypeScript', 'Soroban'] },
    });
    const future = new Date(Date.now() + 7 * 86_400_000);
    const mk = (title: string, tags: string[], extra: object = {}) =>
      db.bounty.create({
        data: { creatorId: client.id, title, description: title, budget: 500, deadline: future, tags, category: 'Development', ...extra },
      });
    const match = await mk('Soroban escrow contract in ts', ['ts', 'soroban-sdk']);
    const weak = await mk('Logo refresh', ['Figma']);
    await mk('Expired', ['ts'], { deadline: new Date(Date.now() - 1000) });
    await mk('Closed', ['ts'], { status: 'COMPLETED' });
    const appliedTo = await mk('Already applied', ['ts']);
    await db.bountyApplication.create({
      data: { bountyId: appliedTo.id, applicantId: me.id, proposal: 'p', proposedBudget: 1, timeline: 1 },
    });
    await db.bounty.create({ data: { creatorId: me.id, title: 'Mine', description: 'm', budget: 1, deadline: future, tags: ['ts'] } });

    const res = await recommendBountiesForUser(db, me.id, { strategy: 'control' });
    const ids = res.recommendations.map((r) => r.bounty.id);
    const titles = res.recommendations.map((r) => r.bounty.title);
    expect(titles).not.toContain('Expired');
    expect(titles).not.toContain('Closed');
    expect(titles).not.toContain('Already applied');
    expect(titles).not.toContain('Mine');
    const iMatch = ids.indexOf(match.id);
    const iWeak = ids.indexOf(weak.id);
    expect(iMatch).toBeGreaterThanOrEqual(0);
    expect(iWeak === -1 || iMatch < iWeak).toBe(true);
    const top = res.recommendations[iMatch];
    expect(top.matchedSkills.sort()).toEqual(['Soroban', 'TypeScript']);

    await recordRecommendationFeedback(db, me.id, { bountyId: match.id, helpful: false });
    const again = await recommendBountiesForUser(db, me.id);
    expect(again.recommendations.map((r) => r.bounty.id)).not.toContain(match.id);

    await expect(recommendBountiesForUser(db, client.id)).rejects.toMatchObject({ status: 404 });
  });
});

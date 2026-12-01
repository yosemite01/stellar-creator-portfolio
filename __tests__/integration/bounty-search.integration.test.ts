import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/lib/generated/prisma/client';

const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@/lib/prisma', () => ({
  get prisma() {
    return db.current;
  },
}));

import { bountyViewSearch } from '@/server/services/search';

const url = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/test_db';
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
db.current = client;

const P = 'bs-it-';
let live = false;
const cleanup = () => client.user.deleteMany({ where: { id: { startsWith: P } } });

beforeAll(async () => {
  try {
    await client.$queryRaw`SELECT fts FROM "Bounty" LIMIT 1`;
    live = true;
    await cleanup();
  } catch {
    console.warn('[bounty-search] no migrated test database; skipping');
  }
});
afterAll(async () => {
  if (live) await cleanup();
  await client.$disconnect();
});

describe('bounty search (Postgres)', () => {
  it('finds new bounties immediately, ranks title matches first and tolerates typos', async () => {
    if (!live) return;
    const u = await client.user.create({ data: { id: `${P}u` } });
    const deadline = new Date(Date.now() + 86_400_000);
    const mk = (title: string, description: string, extra: object = {}) =>
      client.bounty.create({ data: { creatorId: u.id, title, description, budget: 500, deadline, ...extra } });
    await mk('Zyxwq escrow contract', 'Build a contract <script>alert(1)</script> with zyxwq milestones', { tags: ['soroban'] });
    await mk('Landing page', 'Mentions zyxwq once in the brief');
    await mk('Zyxwq audit', 'cancelled work', { status: 'CANCELLED' });

    const results = await bountyViewSearch({ query: 'zyxwq', limit: 10 });
    const titles = results.map((r) => r.title);
    expect(titles).toEqual(['Zyxwq escrow contract', 'Landing page']);
    expect(results[0].snippet).toContain('<mark>');
    expect(results[0].snippet).not.toContain('<script>');

    const typo = await bountyViewSearch({ query: 'zyxwq escrw contrct', limit: 10 });
    expect(typo.map((r) => r.title)).toContain('Zyxwq escrow contract');

    const filtered = await bountyViewSearch({ query: 'zyxwq', tags: ['soroban'], status: 'OPEN', maxBudget: 600 });
    expect(filtered.map((r) => r.title)).toEqual(['Zyxwq escrow contract']);
  });
});

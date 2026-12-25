import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/lib/generated/prisma/client';
import { createReport, getModerationQueue, resolveReports } from '@/server/services/moderation';

const url = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/test_db';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const P = 'mod-it-';
let live = false;

const cleanup = () => db.user.deleteMany({ where: { id: { startsWith: P } } });

beforeAll(async () => {
  try {
    await db.$queryRaw`SELECT 1 FROM "ModerationReport" LIMIT 1`;
    live = true;
    await cleanup();
  } catch {
    console.warn('[moderation] no migrated test database; skipping');
  }
});
afterAll(async () => {
  if (live) await cleanup();
  await db.$disconnect();
});

describe('moderation (Postgres)', () => {
  it('collects reports per target and resolves them with an action', async () => {
    if (!live) return;
    const [owner, r1, r2, admin, outsider] = await Promise.all(
      ['owner', 'r1', 'r2', 'admin', 'outsider'].map((n) =>
        db.user.create({ data: { id: `${P}${n}`, role: n === 'admin' ? 'ADMIN' : 'USER' } }),
      ),
    );
    const bounty = await db.bounty.create({
      data: { creatorId: owner.id, title: 'Send 10 XLM to unlock', description: 'd', budget: 1, deadline: new Date(Date.now() + 86_400_000) },
    });
    const thread = await db.thread.create({ data: {} }).catch(() => null);
    let messageId: string | null = null;

    await createReport(db, r1, { targetType: 'bounty', targetId: bounty.id, reason: 'scam' });
    await createReport(db, r2, { targetType: 'bounty', targetId: bounty.id, reason: 'spam' });
    await expect(createReport(db, r1, { targetType: 'bounty', targetId: bounty.id, reason: 'scam' })).rejects.toMatchObject({ status: 409 });
    await expect(createReport(db, owner, { targetType: 'bounty', targetId: bounty.id, reason: 'spam' })).rejects.toMatchObject({ status: 400 });
    await expect(createReport(db, r1, { targetType: 'review', targetId: 'missing', reason: 'spam' })).rejects.toMatchObject({ status: 404 });

    if (thread) {
      const msg = await db.message.create({
        data: { threadId: thread.id, senderId: owner.id, recipientId: r1.id, ciphertext: 'x', iv: 'y', plainText: 'buy followers' },
      });
      await expect(createReport(db, outsider, { targetType: 'message', targetId: msg.id, reason: 'spam' })).rejects.toMatchObject({ status: 403 });
      await createReport(db, r1, { targetType: 'message', targetId: msg.id, reason: 'spam' });
      messageId = msg.id;
    }

    const queue = await getModerationQueue(db, { status: 'open' });
    const item = queue.items.find((i) => i.targetId === bounty.id)!;
    expect(item).toMatchObject({ targetType: 'bounty', reportCount: 2, reasons: { scam: 1, spam: 1 } });
    expect(item.target?.preview).toContain('Send 10 XLM');
    expect(queue.items[0].targetId).toBe(bounty.id); // most reported first

    await expect(resolveReports(db, r1, { targetType: 'bounty', targetId: bounty.id, action: 'remove', note: 'scam' })).rejects.toMatchObject({ status: 403 });
    const out = await resolveReports(db, admin, { targetType: 'bounty', targetId: bounty.id, action: 'suspend_owner', note: 'advance-fee scam' });
    expect(out).toMatchObject({ resolvedReports: 2, ownerId: owner.id });
    const suspended = await db.user.findUnique({ where: { id: owner.id } });
    expect(suspended?.suspendedAt).not.toBeNull();

    await resolveReports(db, admin, { targetType: 'bounty', targetId: bounty.id, action: 'remove', note: 'again' }).catch((e) =>
      expect(e.status).toBe(404),
    );
    const closed = await getModerationQueue(db, { status: 'actioned' });
    expect(closed.items.find((i) => i.targetId === bounty.id)?.reports[0]).toMatchObject({ action: 'suspend_owner' });
    const audit = await db.auditLog.findFirst({ where: { resource: 'moderation', resourceId: `bounty:${bounty.id}` } });
    expect(audit?.entryHash).toMatch(/^[0-9a-f]{64}$/);

    // Removing reported content flags its owner (leaderboard anti-gaming).
    if (messageId) {
      expect((await db.user.findUnique({ where: { id: owner.id } }))?.flaggedAt).toBeNull();
      await resolveReports(db, admin, { targetType: 'message', targetId: messageId, action: 'remove', note: 'spam' });
      expect((await db.user.findUnique({ where: { id: owner.id } }))?.flaggedAt).not.toBeNull();
    }
  });
});

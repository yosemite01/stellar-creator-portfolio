/**
 * User reports and the admin moderation queue.
 *
 * Users report a bounty, review, creator profile or message. Reports are
 * grouped by target in the queue, most-reported first, and an admin
 * resolves every open report on a target at once:
 *
 *   dismiss        nothing changes; reports closed as dismissed
 *   remove         bounty -> CANCELLED, review -> REJECTED, message
 *                  content withdrawn, creator profile hidden from matching
 *   suspend_owner  the content's owner is suspended and signed out
 *
 * Each resolution is audited. Admin accounts cannot be suspended here.
 */
import type { PrismaClient } from '@/lib/generated/prisma/client';
import { z } from 'zod';
import { HttpError } from '@/server/api/http';
import type { Actor } from '@/server/services/escrow-milestones';

type Db = PrismaClient;

export const TARGET_TYPES = ['bounty', 'review', 'creator', 'message'] as const;
export const REASONS = ['spam', 'scam', 'abuse', 'plagiarism', 'inappropriate', 'other'] as const;
export const ACTIONS = ['dismiss', 'remove', 'suspend_owner'] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

/** Open reports one user may file per rolling 24 hours. */
export const DAILY_REPORT_LIMIT = 20;

export const createReportSchema = z
  .object({
    targetType: z.enum(TARGET_TYPES),
    targetId: z.string().trim().min(1).max(64),
    reason: z.enum(REASONS),
    details: z.string().trim().max(2000).optional(),
  })
  .strict()
  .refine((r) => r.reason !== 'other' || (r.details && r.details.length >= 10), {
    message: 'Describe the problem (at least 10 characters) when the reason is "other"',
    path: ['details'],
  });

export const resolveReportsSchema = z
  .object({
    targetType: z.enum(TARGET_TYPES),
    targetId: z.string().trim().min(1).max(64),
    action: z.enum(ACTIONS),
    note: z.string().trim().min(3).max(2000),
  })
  .strict();

interface TargetInfo {
  ownerId: string;
  preview: string;
  /** For messages: users allowed to report it. */
  participants?: string[];
}

async function loadTarget(db: Db, type: TargetType, id: string): Promise<TargetInfo | null> {
  switch (type) {
    case 'bounty': {
      const b = await db.bounty.findUnique({ where: { id }, select: { creatorId: true, title: true, status: true } });
      return b && { ownerId: b.creatorId, preview: `${b.title} (${b.status})` };
    }
    case 'review': {
      const r = await db.review.findUnique({ where: { id }, select: { reviewerId: true, title: true, rating: true } });
      return r && { ownerId: r.reviewerId, preview: `${r.rating}/5 — ${r.title}` };
    }
    case 'creator': {
      const c = await db.creatorProfile.findFirst({
        where: { OR: [{ id }, { userId: id }] },
        select: { userId: true, displayName: true },
      });
      return c && { ownerId: c.userId, preview: c.displayName };
    }
    case 'message': {
      const m = await db.message.findUnique({
        where: { id },
        select: { senderId: true, recipientId: true, plainText: true, status: true },
      });
      return (
        m && {
          ownerId: m.senderId,
          participants: [m.senderId, m.recipientId],
          // Messages are end-to-end encrypted: only the optional excerpt the
          // client chose to index is ever shown to moderators.
          preview: m.status === 'removed' ? '[removed]' : (m.plainText ?? '[encrypted message]').slice(0, 280),
        }
      );
    }
  }
}

export async function createReport(db: Db, actor: Actor, input: z.infer<typeof createReportSchema>) {
  const target = await loadTarget(db, input.targetType, input.targetId);
  if (!target) throw new HttpError(404, 'Reported content not found');
  if (target.ownerId === actor.id) throw new HttpError(400, 'You cannot report your own content');
  if (target.participants && !target.participants.includes(actor.id)) {
    throw new HttpError(403, 'You can only report messages you received');
  }
  const recent = await db.moderationReport.count({
    where: { reporterId: actor.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
  });
  if (recent >= DAILY_REPORT_LIMIT) throw new HttpError(429, 'Report limit reached, try again tomorrow');

  const res = await db.moderationReport.createMany({
    data: [
      {
        reporterId: actor.id,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        details: input.details ?? null,
      },
    ],
    skipDuplicates: true,
  });
  if (res.count === 0) throw new HttpError(409, 'You already reported this');
  return { reported: true };
}

export async function getModerationQueue(
  db: Db,
  opts: { status?: 'open' | 'actioned' | 'dismissed'; targetType?: TargetType | null; page?: number; limit?: number },
) {
  const status = opts.status ?? 'open';
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const page = Math.max(opts.page ?? 1, 1);
  const where = { status, ...(opts.targetType ? { targetType: opts.targetType } : {}) };

  const [groups, totalTargets] = await Promise.all([
    db.moderationReport.groupBy({
      by: ['targetType', 'targetId'],
      where,
      _count: { _all: true },
      _max: { createdAt: true },
      orderBy: [{ _count: { targetId: 'desc' } }, { _max: { createdAt: 'desc' } }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.moderationReport
      .groupBy({ by: ['targetType', 'targetId'], where })
      .then((g) => g.length),
  ]);

  const items = await Promise.all(
    groups.map(async (g) => {
      const [reports, target] = await Promise.all([
        db.moderationReport.findMany({
          where: { ...where, targetType: g.targetType, targetId: g.targetId },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            id: true,
            reason: true,
            details: true,
            createdAt: true,
            action: true,
            resolutionNote: true,
            resolvedAt: true,
            reporter: { select: { id: true, name: true } },
          },
        }),
        loadTarget(db, g.targetType as TargetType, g.targetId),
      ]);
      const reasons: Record<string, number> = {};
      for (const r of reports) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
      return {
        targetType: g.targetType,
        targetId: g.targetId,
        reportCount: g._count._all,
        latestAt: g._max.createdAt,
        reasons,
        target: target ? { ownerId: target.ownerId, preview: target.preview } : null,
        reports,
      };
    }),
  );
  return { items, total: totalTargets, page, limit };
}

export async function resolveReports(
  db: Db,
  admin: Actor,
  input: z.infer<typeof resolveReportsSchema>,
  meta: { requestPath?: string } = {},
) {
  if (admin.role !== 'ADMIN') throw new HttpError(403, 'Admin only');
  const { targetType, targetId, action, note } = input;
  const open = await db.moderationReport.count({ where: { targetType, targetId, status: 'open' } });
  if (open === 0) throw new HttpError(404, 'No open reports for this target');
  const target = await loadTarget(db, targetType, targetId);

  return db.$transaction(async (tx) => {
    if (action !== 'dismiss' && !target) throw new HttpError(404, 'Reported content no longer exists');

    if (action === 'remove' && target) {
      if (targetType === 'bounty') {
        await tx.bounty.update({ where: { id: targetId }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      } else if (targetType === 'review') {
        await tx.review.update({ where: { id: targetId }, data: { status: 'REJECTED' } });
      } else if (targetType === 'message') {
        await tx.message.update({ where: { id: targetId }, data: { status: 'removed', plainText: null } });
      } else {
        await tx.creatorProfile.updateMany({
          where: { OR: [{ id: targetId }, { userId: targetId }] },
          data: { acceptingWork: false },
        });
      }
    }
    // Removal confirms a violation: flag the owner so they drop off the
    // public leaderboard. The first flag time is kept.
    if (action === 'remove' && target?.ownerId) {
      await tx.user.updateMany({
        where: { id: target.ownerId, flaggedAt: null },
        data: { flaggedAt: new Date() },
      });
    }
    if (action === 'suspend_owner' && target) {
      const owner = await tx.user.findUnique({ where: { id: target.ownerId }, select: { role: true } });
      if (owner?.role === 'ADMIN') throw new HttpError(400, 'Admins cannot be suspended from the moderation queue');
      await tx.user.update({
        where: { id: target.ownerId },
        data: { suspendedAt: new Date(), suspensionReason: `Moderation: ${note}`.slice(0, 500) },
      });
      await tx.session.deleteMany({ where: { userId: target.ownerId } });
    }

    const resolved = await tx.moderationReport.updateMany({
      where: { targetType, targetId, status: 'open' },
      data: {
        status: action === 'dismiss' ? 'dismissed' : 'actioned',
        action,
        resolutionNote: note,
        resolvedById: admin.id,
        resolvedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        userId: admin.id,
        resource: 'moderation',
        action: `resolve.${action}`,
        resourceId: `${targetType}:${targetId}`,
        status: 'SUCCESS',
        payload: { targetType, targetId, action, note, reports: resolved.count, ownerId: target?.ownerId ?? null },
        requestPath: meta.requestPath ?? null,
        httpMethod: 'POST',
      },
    });
    return { resolvedReports: resolved.count, action, ownerId: target?.ownerId ?? null };
  });
}

/**
 * Admin bounty moderation (#1913).
 *
 * Replaces the client-side mock list on /admin/bounties. "Flagged" is not a
 * bounty status: a bounty is flagged while it has open moderation reports
 * (see server/services/moderation.ts), so admin flags and user reports share
 * one queue. Every admin action writes an AuditLog row server-side.
 *
 *   flag     files an admin moderation report on the bounty
 *   approve  dismisses every open report on the bounty
 *   delete   cancels the bounty (soft delete; escrow/applications are kept)
 */
import type { PrismaClient } from '@/lib/generated/prisma/client';
import { z } from 'zod';
import { HttpError } from '@/server/api/http';
import type { Actor } from '@/server/services/escrow-milestones';

type Db = PrismaClient;

export const ADMIN_BOUNTY_STATUSES = ['open', 'in-progress', 'completed', 'cancelled', 'flagged'] as const;
export type AdminBountyStatus = (typeof ADMIN_BOUNTY_STATUSES)[number];

const TO_DB_STATUS = {
  open: 'OPEN',
  'in-progress': 'IN_PROGRESS',
  completed: 'COMPLETED',
  cancelled: 'CANCELLED',
} as const;

const FROM_DB_STATUS: Record<string, AdminBountyStatus> = {
  OPEN: 'open',
  IN_PROGRESS: 'in-progress',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
};

export const moderateBountySchema = z
  .object({
    action: z.enum(['flag', 'approve', 'delete']),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

export interface AdminBountyRow {
  id: string;
  title: string;
  postedBy: string;
  budget: number;
  status: AdminBountyStatus;
  category: string;
  applicants: number;
  postedAt: string;
  flagReason?: string;
}

export async function listAdminBounties(
  db: Db,
  opts: { q?: string | null; status?: AdminBountyStatus | null; page?: number; limit?: number } = {},
) {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const page = Math.max(opts.page ?? 1, 1);

  const openReports = await db.moderationReport.findMany({
    where: { targetType: 'bounty', status: 'open' },
    select: { targetId: true, reason: true, details: true },
    orderBy: { createdAt: 'desc' },
  });
  const flagged = new Map<string, { count: number; latest: string }>();
  for (const r of openReports) {
    const cur = flagged.get(r.targetId);
    if (cur) cur.count += 1;
    else flagged.set(r.targetId, { count: 1, latest: r.details || r.reason });
  }

  const where: Record<string, unknown> = {};
  if (opts.q) {
    where.OR = [
      { title: { contains: opts.q, mode: 'insensitive' } },
      { creator: { name: { contains: opts.q, mode: 'insensitive' } } },
    ];
  }
  if (opts.status === 'flagged') where.id = { in: [...flagged.keys()] };
  else if (opts.status) where.status = TO_DB_STATUS[opts.status];

  const [rows, total] = await Promise.all([
    db.bounty.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        title: true,
        budget: true,
        status: true,
        category: true,
        createdAt: true,
        creator: { select: { name: true } },
        _count: { select: { applications: true } },
      },
    }),
    db.bounty.count({ where }),
  ]);

  const items: AdminBountyRow[] = rows.map((b) => {
    const f = flagged.get(b.id);
    return {
      id: b.id,
      title: b.title,
      postedBy: b.creator?.name ?? 'Unknown',
      budget: b.budget,
      status: f && b.status !== 'CANCELLED' ? 'flagged' : FROM_DB_STATUS[b.status] ?? 'open',
      category: b.category ?? 'Uncategorized',
      applicants: b._count.applications,
      postedAt: b.createdAt.toISOString().slice(0, 10),
      ...(f ? { flagReason: `${f.count} open report${f.count > 1 ? 's' : ''}: ${f.latest}` } : {}),
    };
  });

  return { items, total, flaggedCount: flagged.size, page, limit };
}

export async function moderateBounty(
  db: Db,
  admin: Actor,
  bountyId: string,
  input: z.infer<typeof moderateBountySchema>,
  meta: { requestPath?: string } = {},
) {
  if (admin.role !== 'ADMIN') throw new HttpError(403, 'Admin only');
  const bounty = await db.bounty.findUnique({ where: { id: bountyId }, select: { id: true, title: true, status: true } });
  if (!bounty) throw new HttpError(404, 'Bounty not found');
  const note = input.note || null;

  return db.$transaction(async (tx) => {
    let affected = 0;
    if (input.action === 'flag') {
      const res = await tx.moderationReport.createMany({
        data: [
          {
            reporterId: admin.id,
            targetType: 'bounty',
            targetId: bountyId,
            reason: 'other',
            details: note ?? 'Flagged by admin for review',
          },
        ],
        skipDuplicates: true,
      });
      if (res.count === 0) {
        // Admin re-flagging a bounty they flagged before: reopen that report.
        const reopened = await tx.moderationReport.updateMany({
          where: { reporterId: admin.id, targetType: 'bounty', targetId: bountyId },
          data: { status: 'open', action: null, resolutionNote: null, resolvedById: null, resolvedAt: null },
        });
        affected = reopened.count;
      } else {
        affected = res.count;
      }
    } else if (input.action === 'approve') {
      const res = await tx.moderationReport.updateMany({
        where: { targetType: 'bounty', targetId: bountyId, status: 'open' },
        data: {
          status: 'dismissed',
          action: 'dismiss',
          resolutionNote: note ?? 'Approved by admin',
          resolvedById: admin.id,
          resolvedAt: new Date(),
        },
      });
      affected = res.count;
    } else {
      if (bounty.status !== 'CANCELLED') {
        await tx.bounty.update({ where: { id: bountyId }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      }
      const res = await tx.moderationReport.updateMany({
        where: { targetType: 'bounty', targetId: bountyId, status: 'open' },
        data: {
          status: 'actioned',
          action: 'remove',
          resolutionNote: note ?? 'Bounty removed by admin',
          resolvedById: admin.id,
          resolvedAt: new Date(),
        },
      });
      affected = res.count;
    }

    await tx.auditLog.create({
      data: {
        userId: admin.id,
        resource: 'bounty',
        action: `admin.${input.action}`,
        resourceId: bountyId,
        status: 'SUCCESS',
        payload: { title: bounty.title, previousStatus: bounty.status, note, reports: affected },
        requestPath: meta.requestPath ?? null,
        httpMethod: 'PATCH',
      },
    });
    return { id: bountyId, action: input.action, reports: affected };
  });
}

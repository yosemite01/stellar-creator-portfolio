// @route-auth: admin
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, intParam, requireAdminActor } from '@/server/api/http';
import { getModerationQueue, TARGET_TYPES, type TargetType } from '@/server/services/moderation';

const STATUSES = ['open', 'actioned', 'dismissed'] as const;

/**
 * GET /api/admin/moderation?status=open&targetType=bounty&page=1&limit=20   (admin)
 * Reported content grouped by target, most-reported first.
 */
export async function GET(req: NextRequest) {
  try {
    await requireAdminActor();
    const sp = req.nextUrl.searchParams;
    const status = STATUSES.find((s) => s === sp.get('status')) ?? 'open';
    const tt = sp.get('targetType');
    const targetType = (TARGET_TYPES as readonly string[]).includes(tt ?? '') ? (tt as TargetType) : null;
    const queue = await getModerationQueue(prisma, {
      status,
      targetType,
      page: intParam(sp.get('page'), 1, 1, 10_000),
      limit: intParam(sp.get('limit'), 20, 1, 100),
    });
    return NextResponse.json(queue);
  } catch (err) {
    return errorResponse(err, 'moderation queue');
  }
}

// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, readJson, requireActor } from '@/server/api/http';
import { disputeMilestone, disputeMilestoneSchema } from '@/server/services/escrow-milestones';
import { notifyMilestoneEvent } from '@/server/services/event-notifications';

type Ctx = { params: Promise<{ id: string; milestoneId: string }> };

/**
 * POST /api/escrows/:id/milestones/:milestoneId/dispute  (client or creator)
 * Body: { reason } (10-2000 chars). Freezes the milestone and opens a
 * Dispute with a 7-day evidence window; other milestones stay releasable.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const actor = await requireActor();
    const { id, milestoneId } = await params;
    const { reason } = await readJson(req, disputeMilestoneSchema);
    const result = await disputeMilestone(prisma, id, milestoneId, actor, reason);
    void notifyMilestoneEvent('disputed', result, milestoneId, actor.id);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return errorResponse(err, 'dispute milestone');
  }
}

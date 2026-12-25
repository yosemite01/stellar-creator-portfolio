// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, requireActor } from '@/server/api/http';
import { releaseMilestone } from '@/server/services/escrow-milestones';
import { notifyMilestoneEvent } from '@/server/services/event-notifications';

type Ctx = { params: Promise<{ id: string; milestoneId: string }> };

/** POST /api/escrows/:id/milestones/:milestoneId/release  (client) */
export async function POST(_req: NextRequest, { params }: Ctx) {
  try {
    const actor = await requireActor();
    const { id, milestoneId } = await params;
    const result = await releaseMilestone(prisma, id, milestoneId, actor);
    void notifyMilestoneEvent('released', result, milestoneId);
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err, 'release milestone');
  }
}

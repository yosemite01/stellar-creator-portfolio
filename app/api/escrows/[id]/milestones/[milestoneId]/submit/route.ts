// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, readJson, requireActor } from '@/server/api/http';
import { submitMilestone, submitMilestoneSchema } from '@/server/services/escrow-milestones';
import { notifyMilestoneEvent } from '@/server/services/event-notifications';

type Ctx = { params: Promise<{ id: string; milestoneId: string }> };

/** POST /api/escrows/:id/milestones/:milestoneId/submit  (creator) Body: { note? } */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const actor = await requireActor();
    const { id, milestoneId } = await params;
    const { note } = await readJson(req, submitMilestoneSchema);
    const result = await submitMilestone(prisma, id, milestoneId, actor, note);
    void notifyMilestoneEvent('submitted', result, milestoneId);
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err, 'submit milestone');
  }
}

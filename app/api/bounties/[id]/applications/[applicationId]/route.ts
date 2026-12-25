// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { revalidateBounties } from '@/lib/cache/revalidate';
import { errorResponse, readJson, requireActor } from '@/server/api/http';
import { reviewApplication, reviewApplicationSchema } from '@/server/services/bounty-applications';
import { notifyApplicationReviewed } from '@/server/services/event-notifications';

type Ctx = { params: Promise<{ id: string; applicationId: string }> };

/**
 * PATCH /api/bounties/:id/applications/:applicationId
 * Body: { action: 'accept' | 'reject' | 'withdraw' }
 * accept/reject: bounty owner. withdraw: the applicant. Accepting moves the
 * bounty to IN_PROGRESS, rejects the other pending applications and opens
 * an escrow (returned as escrowId).
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const actor = await requireActor();
    const { id, applicationId } = await params;
    const { action } = await readJson(req, reviewApplicationSchema);
    const outcome = await reviewApplication(prisma, id, applicationId, actor, action);
    if (action === 'accept') {
      // Cache revalidation is best-effort.
      await revalidateBounties(id).catch(() => undefined);
    }
    void notifyApplicationReviewed(outcome);
    return NextResponse.json(outcome);
  } catch (err) {
    return errorResponse(err, 'review application');
  }
}

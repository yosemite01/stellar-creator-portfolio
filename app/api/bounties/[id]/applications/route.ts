// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, requireActor } from '@/server/api/http';
import { listApplicationsForBounty } from '@/server/services/bounty-applications';

/**
 * GET /api/bounties/:id/applications   (bounty owner or admin)
 * Applications with the applicant's profile summary and reputation.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireActor();
    const { id } = await params;
    const applications = await listApplicationsForBounty(prisma, id, actor);
    return NextResponse.json({ applications });
  } catch (err) {
    return errorResponse(err, 'list applications');
  }
}

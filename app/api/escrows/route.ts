// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, intParam, requireActor } from '@/server/api/http';
import { listEscrowsForUser } from '@/server/services/escrow-milestones';

/**
 * GET /api/escrows?limit=50
 * Escrows where the caller is the client or the creator, with milestones.
 */
export async function GET(req: NextRequest) {
  try {
    const actor = await requireActor();
    const limit = intParam(req.nextUrl.searchParams.get('limit'), 50, 1, 100);
    const escrows = await listEscrowsForUser(prisma, actor.id, limit);
    return NextResponse.json({ escrows });
  } catch (err) {
    return errorResponse(err, 'list escrows');
  }
}

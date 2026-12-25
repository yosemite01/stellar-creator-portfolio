// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, intParam, requireActor } from '@/server/api/http';
import { recommendBountiesForUser } from '@/server/services/bounty-recommendations';

/**
 * GET /api/bounties/recommended?limit=10   (session; caller must have a creator profile)
 * Open bounties ranked for the signed-in creator, with match reasons.
 */
export async function GET(req: NextRequest) {
  try {
    const actor = await requireActor();
    const result = await recommendBountiesForUser(prisma, actor.id, {
      limit: intParam(req.nextUrl.searchParams.get('limit'), 10, 1, 50),
    });
    return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return errorResponse(err, 'bounty recommendations');
  }
}

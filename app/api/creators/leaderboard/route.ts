// @route-auth: public
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, intParam } from '@/server/api/http';
import { getLeaderboard } from '@/server/services/reputation';

/**
 * GET /api/creators/leaderboard?limit=20&discipline=Design   (public)
 * Top creators by reputation score, from the stored snapshots. Creators
 * with no track record yet (tier "new") and suspended accounts are left out.
 */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const discipline = sp.get('discipline')?.trim().slice(0, 100) || null;
    const creators = await getLeaderboard(prisma, {
      limit: intParam(sp.get('limit'), 20, 1, 100),
      discipline,
    });
    return NextResponse.json({ creators }, { headers: { 'Cache-Control': 'public, max-age=300' } });
  } catch (err) {
    return errorResponse(err, 'leaderboard');
  }
}

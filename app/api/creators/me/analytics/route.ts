// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, intParam, requireActor } from '@/server/api/http';
import { getPortfolioAnalytics } from '@/server/services/portfolio-analytics';

/**
 * GET /api/creators/me/analytics?days=30   (session; caller's creator profile)
 * Profile views (daily series, previous-period change, top referrers) and
 * the application -> acceptance -> completion -> earnings funnel.
 */
export async function GET(req: NextRequest) {
  try {
    const actor = await requireActor();
    const days = intParam(req.nextUrl.searchParams.get('days'), 30, 7, 365);
    const analytics = await getPortfolioAnalytics(prisma, actor.id, days);
    return NextResponse.json(analytics, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return errorResponse(err, 'portfolio analytics');
  }
}

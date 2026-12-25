// @route-auth: cron
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { authorizeCron } from '@/server/api/cron-auth';
import { errorResponse } from '@/server/api/http';
import { refreshAllReputations, revalidateLeaderboardCache } from '@/server/services/reputation';

/**
 * POST /api/admin/cron/reputation
 * Rebuilds every creator's reputation snapshot (feeds the leaderboard).
 * Auth: X-Cron-Secret header or an ADMIN session.
 */
export async function POST(req: NextRequest) {
  const actor = await authorizeCron(req, 'reputation');
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const started = Date.now();
    const refreshed = await refreshAllReputations(prisma);
    revalidateLeaderboardCache();
    return NextResponse.json({ refreshed, durationMs: Date.now() - started });
  } catch (err) {
    return errorResponse(err, 'reputation cron');
  }
}

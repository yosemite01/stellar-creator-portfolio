// @route-auth: session
/**
 * GET /api/feature-flags/evaluate?flag=<name>[&platform=<ios|android|web>]
 *
 * Edge-compatible flag evaluation endpoint.
 * Returns { enabled: boolean } with 60s cache-control header.
 */

import { NextRequest, NextResponse } from 'next/server';
import { evaluateFlag } from '@/lib/feature-flags/service';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';

export const runtime = 'nodejs'; // needs Prisma + Redis

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const flagName = searchParams.get('flag');

  if (!flagName) {
    return NextResponse.json({ error: 'flag parameter is required' }, { status: 400 });
  }

  // Identity comes only from the session. A `userId` query param is ignored
  // so an anonymous caller cannot evaluate flags as (or probe the rollout
  // bucket of) another user.
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;

  const ctx = {
    userId,
    role: (session?.user as { role?: string })?.role,
    platform: (searchParams.get('platform') as 'ios' | 'android' | 'web') ?? undefined,
  };

  const enabled = await evaluateFlag(flagName, ctx, { logEvaluation: true });

  return NextResponse.json(
    { enabled, flag: flagName },
    {
      headers: {
        // Per-user results must never be stored by a shared cache.
        'Cache-Control': userId
          ? 'private, max-age=60'
          : 'public, max-age=60, s-maxage=60, stale-while-revalidate=30',
      },
    },
  );
}

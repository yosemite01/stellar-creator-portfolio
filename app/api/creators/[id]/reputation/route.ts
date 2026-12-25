// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from '@/lib/auth/auth';
import { errorResponse, HttpError } from '@/server/api/http';
import { findCreator, refreshCreatorReputation } from '@/server/services/reputation';

/**
 * GET /api/creators/:id/reputation   (public; :id = CreatorProfile id or User id)
 *
 * Recomputes the creator's score from completed bounties, approved reviews,
 * dispute outcomes and payouts. `totalEarned` is only returned to the
 * creator themself and admins.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new HttpError(400, 'Invalid creator id');
    const creator = await findCreator(prisma, id);
    if (!creator) throw new HttpError(404, 'Creator not found');

    const { totalEarned, ...reputation } = await refreshCreatorReputation(prisma, creator);
    const session = await getServerSession();
    const viewer = session?.user as { id?: string; role?: string } | undefined;
    const privileged = viewer?.id === creator.userId || viewer?.role === 'ADMIN';

    return NextResponse.json(
      {
        creatorId: creator.id,
        userId: creator.userId,
        displayName: creator.displayName,
        ...reputation,
        ...(privileged ? { totalEarned } : {}),
      },
      { headers: { 'Cache-Control': privileged ? 'private, no-store' : 'public, max-age=60' } },
    );
  } catch (err) {
    return errorResponse(err, 'creator reputation');
  }
}

// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from '@/lib/auth/auth';
import { errorResponse, HttpError } from '@/server/api/http';
import { recordProfileView } from '@/server/services/portfolio-analytics';

/**
 * POST /api/creators/:id/views   (public; :id = CreatorProfile id or User id)
 * Body (optional): { referrer?: string } — the page's document.referrer.
 * Counts at most one view per viewer per profile per UTC day; bots and the
 * creator's own visits are ignored. 202 whether or not the view was counted,
 * so the response cannot be used to probe who viewed what; 404 for an
 * unknown creator.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new HttpError(400, 'Invalid creator id');
    let referrer: string | null = null;
    try {
      const body = (await req.json()) as { referrer?: unknown };
      if (typeof body?.referrer === 'string') referrer = body.referrer.slice(0, 2000);
    } catch {
      // body is optional
    }
    const session = await getServerSession();
    await recordProfileView(prisma, {
      creatorId: id,
      viewerUserId: (session?.user as { id?: string } | undefined)?.id ?? null,
      ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip'),
      userAgent: req.headers.get('user-agent'),
      referrer: referrer ?? req.headers.get('referer'),
      ownHost: req.nextUrl.hostname,
    });
    return new NextResponse(null, { status: 202 });
  } catch (err) {
    return errorResponse(err, 'record profile view');
  }
}

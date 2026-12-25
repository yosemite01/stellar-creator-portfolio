// @route-auth: admin
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, readJson, requireAdminActor } from '@/server/api/http';
import { moderateBounty, moderateBountySchema } from '@/server/services/admin-bounties';

/**
 * PATCH /api/admin/bounties/:id   (admin)
 * Body: { action: 'flag' | 'approve' | 'delete', note?: string }
 * Persists the moderation decision and writes an audit log entry.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdminActor();
    const { id } = await params;
    const body = await readJson(req, moderateBountySchema);
    const result = await moderateBounty(prisma, admin, id, body, { requestPath: req.nextUrl.pathname });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err, 'moderate bounty');
  }
}

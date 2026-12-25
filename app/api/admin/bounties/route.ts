// @route-auth: admin
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, intParam, requireAdminActor } from '@/server/api/http';
import { ADMIN_BOUNTY_STATUSES, listAdminBounties, type AdminBountyStatus } from '@/server/services/admin-bounties';

/**
 * GET /api/admin/bounties?q=&status=open|in-progress|completed|cancelled|flagged&page=1&limit=50   (admin)
 */
export async function GET(req: NextRequest) {
  try {
    await requireAdminActor();
    const sp = req.nextUrl.searchParams;
    const s = sp.get('status');
    const status = (ADMIN_BOUNTY_STATUSES as readonly string[]).includes(s ?? '') ? (s as AdminBountyStatus) : null;
    const result = await listAdminBounties(prisma, {
      q: sp.get('q')?.trim().slice(0, 200) || null,
      status,
      page: intParam(sp.get('page'), 1, 1, 10_000),
      limit: intParam(sp.get('limit'), 50, 1, 100),
    });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err, 'admin bounties');
  }
}

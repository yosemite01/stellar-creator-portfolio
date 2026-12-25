// @route-auth: admin
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, readJson, requireAdminActor } from '@/server/api/http';
import { resolveReports, resolveReportsSchema } from '@/server/services/moderation';

/**
 * POST /api/admin/moderation/resolve   (admin)
 * Body: { targetType, targetId, action: 'dismiss'|'remove'|'suspend_owner', note }
 * Resolves every open report on the target and audits the decision.
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdminActor();
    const body = await readJson(req, resolveReportsSchema);
    const result = await resolveReports(prisma, admin, body, { requestPath: req.nextUrl.pathname });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err, 'resolve reports');
  }
}

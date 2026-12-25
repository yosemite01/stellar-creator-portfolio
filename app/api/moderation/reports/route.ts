// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, readJson, requireActor } from '@/server/api/http';
import { createReport, createReportSchema } from '@/server/services/moderation';

/**
 * POST /api/moderation/reports   (session)
 * Body: { targetType: 'bounty'|'review'|'creator'|'message', targetId,
 *         reason: 'spam'|'scam'|'abuse'|'plagiarism'|'inappropriate'|'other', details? }
 * 201 on success; 409 if already reported by the caller; 429 past 20/day.
 * Messages can only be reported by their recipient.
 */
export async function POST(req: NextRequest) {
  try {
    const actor = await requireActor();
    const body = await readJson(req, createReportSchema);
    return NextResponse.json(await createReport(prisma, actor, body), { status: 201 });
  } catch (err) {
    return errorResponse(err, 'create report');
  }
}

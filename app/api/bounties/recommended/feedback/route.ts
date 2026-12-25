// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, readJson, requireActor } from '@/server/api/http';
import {
  recommendationFeedbackSchema,
  recordRecommendationFeedback,
} from '@/server/services/bounty-recommendations';

/**
 * POST /api/bounties/recommended/feedback   (session)
 * Body: { bountyId, helpful: boolean, score? }. `helpful: false` removes the
 * bounty from the caller's future recommendations.
 */
export async function POST(req: NextRequest) {
  try {
    const actor = await requireActor();
    const body = await readJson(req, recommendationFeedbackSchema);
    const feedback = await recordRecommendationFeedback(prisma, actor.id, body);
    return NextResponse.json({ feedback }, { status: 201 });
  } catch (err) {
    return errorResponse(err, 'recommendation feedback');
  }
}

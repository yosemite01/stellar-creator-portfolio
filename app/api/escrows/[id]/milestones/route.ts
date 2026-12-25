// @route-auth: session
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, readJson, requireActor } from '@/server/api/http';
import {
  getEscrowMilestones,
  milestonePlanSchema,
  setMilestonePlan,
} from '@/server/services/escrow-milestones';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/escrows/:id/milestones  (client, creator or admin) */
export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    const actor = await requireActor();
    const { id } = await params;
    return NextResponse.json(await getEscrowMilestones(prisma, id, actor));
  } catch (err) {
    return errorResponse(err, 'get milestones');
  }
}

/**
 * PUT /api/escrows/:id/milestones  (client only)
 * Body: { milestones: [{ title, description?, amount }] }, amounts summing
 * to the escrow amount. Replaces the plan while every milestone is pending.
 */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    const actor = await requireActor();
    const { id } = await params;
    const body = await readJson(req, milestonePlanSchema);
    return NextResponse.json(await setMilestonePlan(prisma, id, actor, body));
  } catch (err) {
    return errorResponse(err, 'set milestone plan');
  }
}

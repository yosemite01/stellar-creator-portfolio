// @route-auth: admin
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth/config';
import { prisma } from '@/lib/prisma';
import {
  MilestoneError,
  resolveMilestoneDispute,
  type MilestoneResolution,
} from '@/server/services/escrow-milestones';
import { notifyMilestoneDisputeResolved } from '@/server/services/event-notifications';
import { requestIdHeaders, withRequestId } from '@/lib/request-id-middleware';
import { requireStepUpAuthentication } from '@/lib/auth/admin-auth';
import { StepUpRequiredError } from '@/lib/auth/step-up';

const RESOLUTIONS = ['release_to_freelancer', 'refund_to_creator', 'split_50_50'] as const;
type Resolution = (typeof RESOLUTIONS)[number];

const resolveSchema = z
  .object({
    resolution: z.enum(RESOLUTIONS),
    note: z.string().min(10).max(2000).optional(),
    // Optional explicit split amounts (in stroops) for split resolutions.
    splitAmounts: z
      .object({
        freelancer: z.number().int().nonnegative(),
        creator: z.number().int().nonnegative(),
      })
      .strict()
      .optional(),
  })
  .strict();

/**
 * POST /api/admin/disputes/:id/resolve
 * Body: { resolution: Resolution, note?: string, splitAmounts?: { freelancer, creator } }
 *
 * Resolves a dispute by:
 * Requires a PAYOUT_APPROVAL step-up cookie (see /api/admin/step-up).
 *
 * 1. Calling the on-chain resolve_dispute via the Stellar API
 * 2. Updating the Dispute record in the DB
 * 3. Writing an AuditLog entry
 */
async function handlePost(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  const adminId = (session?.user as { id?: string })?.id;
  const role = (session?.user as { role?: string })?.role;

  if (!adminId || role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }

  const { id: disputeId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = resolveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid request body', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { resolution, note, splitAmounts } = parsed.data;

  // Resolving moves escrowed funds: require a fresh WebAuthn step-up (#1904).
  try {
    await requireStepUpAuthentication(adminId, 'PAYOUT_APPROVAL');
  } catch (e) {
    if (e instanceof StepUpRequiredError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: 403 });
    }
    throw e;
  }

  const dispute = await prisma.dispute.findUnique({ where: { id: disputeId } });
  if (!dispute) {
    return NextResponse.json({ error: 'Dispute not found' }, { status: 404 });
  }
  if (dispute.status !== 'open') {
    return NextResponse.json({ error: 'Dispute is not open' }, { status: 409 });
  }

  // A milestone dispute settles only that milestone, off-chain balances
  // included (server/services/escrow-milestones.ts).
  if (dispute.milestoneId) {
    const milestone = await prisma.escrowMilestone.findUnique({
      where: { id: dispute.milestoneId },
      select: { amount: true },
    });
    if (!milestone) {
      return NextResponse.json({ error: 'Milestone not found' }, { status: 404 });
    }
    let milestoneResolution: MilestoneResolution;
    if (resolution === 'release_to_freelancer') {
      milestoneResolution = { outcome: 'release' };
    } else if (resolution === 'refund_to_creator') {
      milestoneResolution = { outcome: 'refund' };
    } else {
      if (splitAmounts && splitAmounts.freelancer + splitAmounts.creator !== milestone.amount) {
        return NextResponse.json(
          { error: 'Split amounts must sum to the milestone amount' },
          { status: 400 }
        );
      }
      milestoneResolution = {
        outcome: 'split',
        creatorAmount: splitAmounts?.freelancer ?? Math.floor(milestone.amount / 2),
      };
    }
    try {
      const result = await resolveMilestoneDispute(
        prisma,
        disputeId,
        { id: adminId, role },
        milestoneResolution
      );
      await prisma.auditLog.create({
        data: {
          userId: adminId,
          resource: 'dispute',
          action: `resolve.${resolution}`,
          resourceId: disputeId,
          status: 'SUCCESS',
          payload: {
            resolution,
            note: note ?? null,
            escrowId: dispute.escrowId,
            milestoneId: dispute.milestoneId,
            creatorAmount: result.creatorAmount,
            clientAmount: result.clientAmount,
          },
          requestPath: req.nextUrl.pathname,
          httpMethod: 'POST',
        },
      });
      void notifyMilestoneDisputeResolved({
        escrowId: dispute.escrowId,
        clientId: dispute.clientId,
        creatorId: dispute.creatorId,
        creatorAmount: result.creatorAmount,
        clientAmount: result.clientAmount,
      });
      return NextResponse.json({ ok: true, resolution, onChainTxId: null, milestone: result });
    } catch (err) {
      if (err instanceof MilestoneError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
  }

  // Validate split amounts against the escrow total when provided.
  if (splitAmounts) {
    const escrow = await prisma.escrow.findUnique({
      where: { id: dispute.escrowId },
      select: { amount: true },
    });
    const escrowTotal = Number(escrow?.amount);
    const sum = splitAmounts.freelancer + splitAmounts.creator;
    if (!Number.isFinite(escrowTotal) || sum !== escrowTotal) {
      return NextResponse.json(
        { error: 'Split amounts must sum to the escrow total' },
        { status: 400 }
      );
    }
  }

  const beforeState = {
    status: dispute.status,
    reason: dispute.reason ?? null,
  };

  // Call the on-chain resolve_dispute function via the backend API
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
  let onChainTxId: string | null = null;
  try {
    const resp = await fetch(`${apiBase}/api/escrow/${dispute.escrowId}/resolve`, {
      method: 'POST',
      headers: requestIdHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ resolution, splitAmounts: splitAmounts ?? null }),
    });
    if (resp.ok) {
      const data = await resp.json();
      onChainTxId = data.txId ?? null;
    }
  } catch {
    // Non-fatal — backend API may not be running in dev; we still update DB
  }

  const updated = await prisma.dispute.update({
    where: { id: disputeId },
    data: { status: 'resolved', reason: resolution },
  });

  const afterState = {
    status: updated.status,
    reason: updated.reason ?? null,
  };

  await prisma.auditLog.create({
    data: {
      userId: adminId,
      resource: 'dispute',
      action: `resolve.${resolution}`,
      resourceId: disputeId,
      status: 'SUCCESS',
      payload: {
        resolution,
        note: note ?? null,
        splitAmounts: splitAmounts ?? null,
        onChainTxId,
        escrowId: dispute.escrowId,
        before: beforeState,
        after: afterState,
      },
      requestPath: req.nextUrl.pathname,
      httpMethod: 'POST',
    },
  });

  return NextResponse.json({ ok: true, resolution, onChainTxId });
}

export const POST = withRequestId(handlePost);

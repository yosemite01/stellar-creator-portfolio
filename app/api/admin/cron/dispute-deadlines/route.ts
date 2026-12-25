// @route-auth: cron
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { prisma } from '@/lib/prisma';
import { resolveMilestoneDispute } from '@/server/services/escrow-milestones';
import { requestIdHeaders, withRequestId } from '@/lib/request-id-middleware';

/**
 * POST /api/admin/cron/dispute-deadlines
 *
 * Automated deadline resolution cron for Issue #1577:
 * Evaluates open disputes whose response deadline has expired and auto-resolves
 * them per platform dispute policy (50/50 split / refund / release per terms).
 *
 * Authorization: Requires valid cron secret in X-Cron-Secret header or ADMIN session.
 */
async function handlePost(req: NextRequest) {
  const cronSecret = req.headers.get('x-cron-secret');
  const validSecret = process.env.CRON_SECRET;

  const authorizedBySecret = (() => {
    if (!validSecret || !cronSecret) return false;
    try {
      const a = Buffer.from(cronSecret);
      const b = Buffer.from(validSecret);
      if (a.length !== b.length) return false;
      return crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  })();

  let authorized = authorizedBySecret;
  let adminId = 'system:cron:dispute-deadlines';

  if (!authorized) {
    const session = await getServerSession(authOptions);
    const role = (session?.user as { role?: string })?.role;
    if (role === 'ADMIN') {
      authorized = true;
      adminId = (session?.user as { id?: string })?.id || adminId;
    }
  }

  if (!authorized) {
    return NextResponse.json(
      { error: 'Unauthorized: Invalid or missing cron secret' },
      { status: 401 }
    );
  }

  // AuditLog.userId references User, so the system actor is recorded in the
  // payload instead (writing 'system:cron:...' violated the foreign key and
  // aborted the run after the first dispute).
  const auditUserId = adminId.startsWith('system:') ? null : adminId;

  try {
    const now = new Date();
    // Query open disputes with an expired deadline
    const expiredDisputes = await prisma.dispute.findMany({
      where: {
        status: 'open',
        deadline: {
          lte: now,
        },
      },
    });

    const resolvedIds: string[] = [];
    const apiBase = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

    for (const dispute of expiredDisputes) {
      // Milestone disputes settle off-chain: split that milestone 50/50 so
      // its funds do not stay frozen after the evidence window closes.
      if (dispute.milestoneId) {
        const milestone = await prisma.escrowMilestone.findUnique({
          where: { id: dispute.milestoneId },
          select: { amount: true },
        });
        if (!milestone) continue;
        try {
          const result = await resolveMilestoneDispute(
            prisma,
            dispute.id,
            { id: adminId, role: 'ADMIN' },
            { outcome: 'split', creatorAmount: Math.floor(milestone.amount / 2) }
          );
          await prisma.auditLog.create({
            data: {
              userId: auditUserId,
              resource: 'dispute',
              action: 'resolve.auto_deadline_expired',
              resourceId: dispute.id,
              status: 'SUCCESS',
              payload: {
                resolution: 'split_50_50',
                reason: 'deadline_expired',
                actor: adminId,
                escrowId: dispute.escrowId,
                milestoneId: dispute.milestoneId,
                creatorAmount: result.creatorAmount,
                clientAmount: result.clientAmount,
                resolvedAt: now.toISOString(),
              },
              requestPath: req.nextUrl.pathname,
              httpMethod: 'POST',
            },
          });
          resolvedIds.push(dispute.id);
        } catch (err) {
          // Another resolver got there first; leave it to them.
          console.warn('Milestone dispute auto-resolution skipped:', (err as Error).message);
        }
        continue;
      }

      // Trigger on-chain resolution via escrow backend if available
      let onChainTxId: string | null = null;
      try {
        const resp = await fetch(`${apiBase}/api/escrow/${dispute.escrowId}/resolve`, {
          method: 'POST',
          headers: requestIdHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ resolution: 'split_50_50' }),
        });
        if (resp.ok) {
          const data = await resp.json();
          onChainTxId = data.txId ?? null;
        }
      } catch {
        // Non-fatal: if contract API is offline, DB resolution proceeds
      }

      await prisma.dispute.update({
        where: { id: dispute.id },
        data: {
          status: 'resolved',
          reason: 'deadline_expired_auto_resolved',
        },
      });

      await prisma.auditLog.create({
        data: {
          userId: auditUserId,
          resource: 'dispute',
          action: 'resolve.auto_deadline_expired',
          resourceId: dispute.id,
          status: 'SUCCESS',
          payload: {
            resolution: 'split_50_50',
            reason: 'deadline_expired',
            actor: adminId,
            escrowId: dispute.escrowId,
            deadline: dispute.deadline,
            resolvedAt: now.toISOString(),
            onChainTxId,
          },
          requestPath: req.nextUrl.pathname,
          httpMethod: 'POST',
        },
      });

      resolvedIds.push(dispute.id);
    }

    return NextResponse.json(
      {
        success: true,
        resolvedCount: resolvedIds.length,
        resolvedIds,
        executedAt: now.toISOString(),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('Dispute deadline auto-resolution job failed:', error);
    return NextResponse.json(
      { error: 'Failed to auto-resolve expired disputes', details: String(error) },
      { status: 500 }
    );
  }
}

export const POST = withRequestId(handlePost);

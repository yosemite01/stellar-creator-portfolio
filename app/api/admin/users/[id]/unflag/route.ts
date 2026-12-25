// @route-auth: admin
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { prisma } from '@/lib/prisma';
import { canSuspendUser } from '@/server/services/permissions';
import { requireStepUpAuthentication } from '@/lib/auth/admin-auth';
import { StepUpRequiredError } from '@/lib/auth/step-up';

/**
 * POST /api/admin/users/:id/unflag
 *
 * Clears a moderation flag (`User.flaggedAt`, set when moderation removes
 * content the user owns), so they appear on the leaderboard again.
 * Same permission as suspension, and the same ACCOUNT_SUSPENSION step-up
 * (see /api/admin/step-up). Audit-logged.
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  const adminId = (session?.user as { id?: string } | undefined)?.id;
  if (!adminId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id: userId } = await params;
  if (!(await canSuspendUser(adminId, userId))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    await requireStepUpAuthentication(adminId, 'ACCOUNT_SUSPENSION');
  } catch (e) {
    if (e instanceof StepUpRequiredError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: 403 });
    }
    throw e;
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { flaggedAt: true } });
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  if (!user.flaggedAt) return NextResponse.json({ error: 'User is not flagged' }, { status: 409 });

  await prisma.user.update({ where: { id: userId }, data: { flaggedAt: null } });
  await prisma.auditLog.create({
    data: {
      userId: adminId,
      resource: 'user',
      action: 'unflag',
      resourceId: userId,
      status: 'SUCCESS',
      payload: { flaggedAt: user.flaggedAt.toISOString() },
      requestPath: `/api/admin/users/${userId}/unflag`,
      httpMethod: 'POST',
    },
  });

  return NextResponse.json({ ok: true });
}

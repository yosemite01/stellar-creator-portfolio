// @route-auth: admin
/**
 * Admin step-up authentication (#1904).
 *
 * GET  /api/admin/step-up?action=PAYOUT_APPROVAL → WebAuthn request options
 * POST /api/admin/step-up                        → verify assertion, set a
 *      short-lived httpOnly step-up cookie bound to the admin + action.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminSession } from '@/lib/auth/admin-auth';
import {
  createStepUpChallenge,
  STEP_UP_ACTIONS,
  STEP_UP_TTL_MS,
  stepUpCookieName,
  verifyStepUpAssertion,
} from '@/lib/auth/step-up';
import { prismaCredentialStore } from '@/lib/auth/step-up-store';
import { writeAuditLog } from '@/server/services/audit';

const actionSchema = z.enum(STEP_UP_ACTIONS as unknown as [string, ...string[]]);

const verifySchema = z.object({
  action: actionSchema,
  credentialId: z.string().min(1).max(1024),
  clientDataJSON: z.string().min(1).max(8192),
  authenticatorData: z.string().min(1).max(8192),
  signature: z.string().min(1).max(1024),
});

async function adminOr401() {
  try {
    return await getAdminSession();
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const admin = await adminOr401();
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = actionSchema.safeParse(req.nextUrl.searchParams.get('action'));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid action' }, { status: 400 });

  const credentials = await prismaCredentialStore.listForUser(admin.userId);
  if (credentials.length === 0) {
    return NextResponse.json(
      { error: 'No WebAuthn credential registered for this admin', code: 'NO_CREDENTIAL' },
      { status: 403 },
    );
  }
  return NextResponse.json(
    createStepUpChallenge(admin.userId, parsed.data as (typeof STEP_UP_ACTIONS)[number], credentials),
  );
}

export async function POST(req: NextRequest) {
  const admin = await adminOr401();
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = verifySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid body' }, { status: 400 });

  const { action: rawAction, ...assertion } = parsed.data;
  const action = rawAction as (typeof STEP_UP_ACTIONS)[number];
  const result = await verifyStepUpAssertion(admin.userId, action, assertion, prismaCredentialStore);

  await writeAuditLog({
    userId: admin.userId,
    resource: 'admin_step_up',
    action: `verify:${action}`,
    status: result.ok ? 'SUCCESS' : 'DENIED',
    errorMessage: result.ok ? null : result.reason,
    meta: { httpMethod: 'POST', requestPath: '/api/admin/step-up' },
  });

  if (!result.ok) {
    return NextResponse.json({ error: 'Step-up verification failed', code: 'STEP_UP_FAILED' }, { status: 403 });
  }

  const res = NextResponse.json({ ok: true, expiresInMs: STEP_UP_TTL_MS });
  res.cookies.set(stepUpCookieName(action), result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: Math.floor(STEP_UP_TTL_MS / 1000),
  });
  return res;
}

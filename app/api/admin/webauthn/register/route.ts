// @route-auth: admin
/**
 * Admin security-key registration for step-up authentication (#1904).
 *
 * GET  /api/admin/webauthn/register → WebAuthn creation options
 * POST /api/admin/webauthn/register → verify the ceremony and store the key
 *
 * The first key needs only an admin session, which bootstraps the admin.
 * Adding another key needs a fresh CREDENTIAL_REGISTRATION step-up with an
 * existing key, so a hijacked session can't quietly add the attacker's key.
 * Every attempt is audit-logged.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminSession, requireStepUpAuthentication, StepUpRequiredError } from '@/lib/auth/admin-auth';
import { createRegistrationChallenge, verifyRegistration } from '@/lib/auth/step-up';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/server/services/audit';

const registerSchema = z.object({
  credentialId: z.string().min(1).max(1024),
  clientDataJSON: z.string().min(1).max(8192),
  authenticatorData: z.string().min(1).max(8192),
  publicKey: z.string().min(1).max(2048),
  publicKeyAlgorithm: z.number().int(),
  label: z.string().trim().min(1).max(100).optional(),
});

async function adminOrNull() {
  try {
    return await getAdminSession();
  } catch {
    return null;
  }
}

/** Existing keys mean a step-up with one of them is required first. */
async function stepUpGate(userId: string): Promise<NextResponse | null> {
  const existing = await prisma.adminWebAuthnCredential.count({ where: { userId } });
  if (existing === 0) return null;
  try {
    await requireStepUpAuthentication(userId, 'CREDENTIAL_REGISTRATION');
    return null;
  } catch (e) {
    if (e instanceof StepUpRequiredError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: 403 });
    }
    throw e;
  }
}

export async function GET() {
  const admin = await adminOrNull();
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const gate = await stepUpGate(admin.userId);
  if (gate) return gate;

  const existing = await prisma.adminWebAuthnCredential.findMany({
    where: { userId: admin.userId },
    select: { credentialId: true },
  });
  const name = admin.email ?? admin.userId;
  return NextResponse.json(
    createRegistrationChallenge(
      { id: admin.userId, name, displayName: admin.name ?? name },
      existing.map((c) => c.credentialId),
    ),
  );
}

export async function POST(req: NextRequest) {
  const admin = await adminOrNull();
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const gate = await stepUpGate(admin.userId);
  if (gate) return gate;

  const parsed = registerSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid body' }, { status: 400 });

  const { label, ...payload } = parsed.data;
  const result = verifyRegistration(admin.userId, payload);

  await writeAuditLog({
    userId: admin.userId,
    resource: 'admin_webauthn_credential',
    action: 'register',
    status: result.ok ? 'SUCCESS' : 'DENIED',
    errorMessage: result.ok ? null : result.reason,
    meta: { httpMethod: 'POST', requestPath: '/api/admin/webauthn/register' },
  });

  if (!result.ok) {
    return NextResponse.json({ error: 'Registration failed', code: 'REGISTRATION_FAILED' }, { status: 400 });
  }

  try {
    await prisma.adminWebAuthnCredential.create({
      data: { userId: admin.userId, ...result.credential, label: label ?? null },
    });
  } catch {
    return NextResponse.json({ error: 'Security key already registered' }, { status: 409 });
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}

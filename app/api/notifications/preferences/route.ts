// @route-auth: session
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from '@/lib/auth/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const hour = z.number().int().min(0).max(23).nullable();

const patchSchema = z
  .object({
    emailBountyAlerts: z.boolean(),
    emailApplicationUpdates: z.boolean(),
    emailMessages: z.boolean(),
    emailMarketing: z.boolean(),
    inAppEnabled: z.boolean(),
    pushEnabled: z.boolean(),
    smsEnabled: z.boolean(),
    digestFrequency: z.enum(['NONE', 'DAILY', 'WEEKLY']),
    quietHoursStart: hour,
    quietHoursEnd: hour,
  })
  .partial()
  .strict()
  .refine(
    (v) =>
      (v.quietHoursStart === undefined) === (v.quietHoursEnd === undefined) &&
      (v.quietHoursStart === null) === (v.quietHoursEnd === null),
    { message: 'quietHoursStart and quietHoursEnd must be set (or cleared) together' },
  );

const select = {
  emailBountyAlerts: true,
  emailApplicationUpdates: true,
  emailMessages: true,
  emailMarketing: true,
  inAppEnabled: true,
  pushEnabled: true,
  smsEnabled: true,
  digestFrequency: true,
  quietHoursStart: true,
  quietHoursEnd: true,
} as const;

async function userId(): Promise<string | null> {
  const session = await getServerSession();
  return (session?.user as { id?: string } | undefined)?.id ?? null;
}

/**
 * GET /api/notifications/preferences returns the caller's delivery
 * preferences, or the defaults if they never saved any.
 */
export async function GET() {
  const id = await userId();
  if (!id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const row = await prisma.notificationPreference.findUnique({ where: { userId: id }, select });
  return NextResponse.json(
    row ?? {
      emailBountyAlerts: true,
      emailApplicationUpdates: true,
      emailMessages: true,
      emailMarketing: false,
      inAppEnabled: true,
      pushEnabled: true,
      smsEnabled: true,
      digestFrequency: 'DAILY',
      quietHoursStart: null,
      quietHoursEnd: null,
    },
  );
}

/**
 * PATCH /api/notifications/preferences updates any subset of the
 * preferences. Honoured by the Next.js dispatcher and the Rust
 * notifications service (#1758).
 */
export async function PATCH(req: Request) {
  const id = await userId();
  if (!id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid body', details: parsed.error.flatten() }, { status: 400 });
  }
  const row = await prisma.notificationPreference.upsert({
    where: { userId: id },
    create: { userId: id, ...parsed.data },
    update: parsed.data,
    select,
  });
  return NextResponse.json(row);
}

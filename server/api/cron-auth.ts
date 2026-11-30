import crypto from 'crypto';
import type { NextRequest } from 'next/server';
import { getServerSession } from '@/lib/auth/auth';

/**
 * Cron endpoints accept either the CRON_SECRET in `x-cron-secret`
 * (compared in constant time) or an ADMIN session. Returns the actor id to
 * record, or null when the caller is not allowed.
 */
export async function authorizeCron(req: NextRequest, jobName: string): Promise<string | null> {
  const provided = req.headers.get('x-cron-secret');
  const expected = process.env.CRON_SECRET;
  if (provided && expected) {
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return `system:cron:${jobName}`;
  }
  const session = await getServerSession();
  const user = session?.user as { id?: string; role?: string } | undefined;
  if (user?.id && user.role === 'ADMIN') return user.id;
  return null;
}

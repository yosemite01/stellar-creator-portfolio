/**
 * Small helpers shared by the session-authenticated JSON route handlers.
 * Errors use the `{ error: string }` shape most routes already return.
 */
import { NextRequest, NextResponse } from 'next/server';
import type { ZodType } from 'zod';
import { getServerSession } from '@/lib/auth/auth';

/** An error that maps directly onto an HTTP status. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export interface SessionActor {
  id: string;
  role?: string | null;
}

/** The signed-in user, or throws a 401. Suspended accounts get a 403. */
export async function requireActor(): Promise<SessionActor> {
  const session = await getServerSession();
  const user = session?.user as { id?: string; role?: string; suspendedAt?: unknown } | undefined;
  if (!user?.id) throw new HttpError(401, 'Unauthorized');
  if (user.suspendedAt) throw new HttpError(403, 'Account suspended');
  return { id: user.id, role: user.role ?? null };
}

export async function requireAdminActor(): Promise<SessionActor> {
  const actor = await requireActor();
  if (actor.role !== 'ADMIN') throw new HttpError(403, 'Admin only');
  return actor;
}

/** Parse and validate a JSON body; 400 on malformed JSON or schema errors. */
export async function readJson<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(400, 'Invalid request body', parsed.error.flatten());
  }
  return parsed.data;
}

/** Turn a thrown error into a JSON response without leaking internals. */
export function errorResponse(err: unknown, context = 'request'): NextResponse {
  if (err instanceof HttpError || (err instanceof Error && typeof (err as HttpError).status === 'number')) {
    const e = err as HttpError;
    return NextResponse.json(
      e.details !== undefined ? { error: e.message, details: e.details } : { error: e.message },
      { status: e.status },
    );
  }
  console.error(`[api] ${context} failed:`, err instanceof Error ? err.message : err);
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
}

/** Clamp an integer query parameter. */
export function intParam(value: string | null, fallback: number, min: number, max: number) {
  const n = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

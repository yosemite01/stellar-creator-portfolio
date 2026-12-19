import { NextRequest } from 'next/server';
import { isSessionRevoked } from './revocation';
import { getMobileSession } from './mobile-session';

export interface Actor {
  id: string;
  sessionId?: string;
  source: 'web' | 'mobile';
}

export class UnauthorizedError extends Error {
  status = 401;
  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

// Short-TTL cache for revocation lookups to avoid hitting the store on every request.
const REVOCATION_CACHE_TTL_MS = 5_000;
const revocationCache = new Map<string, { revoked: boolean; expiresAt: number }>();

async function isRevokedCached(sessionId: string): Promise<boolean> {
  const now = Date.now();
  const cached = revocationCache.get(sessionId);
  if (cached && cached.expiresAt > now) {
    return cached.revoked;
  }
  const revoked = await isSessionRevoked(sessionId);
  revocationCache.set(sessionId, { revoked, expiresAt: now + REVOCATION_CACHE_TTL_MS });
  return revoked;
}

export function clearRevocationCache(sessionId?: string): void {
  if (sessionId) {
    revocationCache.delete(sessionId);
  } else {
    revocationCache.clear();
  }
}

/**
 * Resolve the current actor from the request and enforce session revocation.
 * Throws UnauthorizedError (401) when the session is missing or revoked.
 */
export async function requireActor(req: NextRequest): Promise<Actor> {
  const mobileSession = await getMobileSession(req);
  if (mobileSession) {
    if (mobileSession.sessionId && (await isRevokedCached(mobileSession.sessionId))) {
      throw new UnauthorizedError('Session has been revoked');
    }
    return {
      id: mobileSession.userId,
      sessionId: mobileSession.sessionId,
      source: 'mobile',
    };
  }

  const sessionId = req.cookies.get('session_id')?.value;
  const userId = req.cookies.get('user_id')?.value;
  if (!sessionId || !userId) {
    throw new UnauthorizedError('Missing session');
  }

  if (await isRevokedCached(sessionId)) {
    throw new UnauthorizedError('Session has been revoked');
  }

  return { id: userId, sessionId, source: 'web' };
}

import type { RevokedToken } from '@/lib/generated/prisma/client';
import { prisma } from '@/lib/prisma';

export type { RevokedToken };

const REVOCATION_CACHE_TTL_MS = 30_000;

interface RevocationCacheEntry {
  revoked: boolean;
  expiresAt: number;
}

const revocationCache = new Map<string, RevocationCacheEntry>();

function getCachedRevocation(jti: string): boolean | undefined {
  const entry = revocationCache.get(jti);
  if (!entry) {
    return undefined;
  }
  if (entry.expiresAt <= Date.now()) {
    revocationCache.delete(jti);
    return undefined;
  }
  return entry.revoked;
}

function setCachedRevocation(jti: string, revoked: boolean): void {
  revocationCache.set(jti, {
    revoked,
    expiresAt: Date.now() + REVOCATION_CACHE_TTL_MS,
  });
}

/**
 * Check if a token has been revoked
 * @param jti - Token ID to check
 * @returns boolean - true if token is revoked
 */
export async function isTokenRevoked(jti: string): Promise<boolean> {
  const cached = getCachedRevocation(jti);
  if (cached !== undefined) {
    return cached;
  }

  const revoked = await prisma.revokedToken.findUnique({
    where: { jti },
  });

  if (!revoked) {
    setCachedRevocation(jti, false);
    return false;
  }

  // Check if revocation has expired (cleanup old entries)
  if (revoked.exp < new Date()) {
    await prisma.revokedToken.delete({ where: { jti } });
    setCachedRevocation(jti, false);
    return false;
  }

  setCachedRevocation(jti, true);
  return true;
}

/**
 * Mark a token as revoked
 * @param jti - Token ID
 * @param exp - Token expiration timestamp (seconds)
 */
export async function revokeToken(jti: string, exp: number): Promise<void> {
  const expiresAt = new Date(exp * 1000);
  await prisma.revokedToken.upsert({
    where: { jti },
    update: { exp: expiresAt },
    create: { jti, exp: expiresAt },
  });
  setCachedRevocation(jti, true);
}

/**
 * Clean up expired revocation entries
 * @returns number - Number of entries cleaned up
 */
export async function cleanupRevokedTokens(): Promise<number> {
  const result = await prisma.revokedToken.deleteMany({
    where: { exp: { lt: new Date() } },
  });

  return result.count;
}

/**
 * Get list of all revoked tokens
 * @returns RevokedToken[]
 */
export async function getRevokedTokens(): Promise<RevokedToken[]> {
  return prisma.revokedToken.findMany({
    orderBy: { createdAt: 'desc' },
  });
}

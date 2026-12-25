import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/auth/rate-limit';
import { checkRate } from '@/server/api/rate-limit';

/**
 * Simple in-memory rate limiter for export endpoints.
 * Tracks exports per user per hour: max 3 exports per admin per hour.
 */

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_EXPORTS_PER_HOUR = 3;
const MAX_PINS_PER_DAY = Number(process.env.MAX_IPFS_PINS_PER_DAY) || 20;
const MAX_ERROR_LOGS_PER_MINUTE =
  Number(process.env.MAX_ERROR_LOGS_PER_MINUTE) || 30;

/**
 * Check if a user can export.
 * Returns true if under limit, false if rate limited.
 */
export function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const key = userId;

  let entry = rateLimitStore.get(key);

  // Clean up expired entries
  if (entry && now >= entry.resetAt) {
    rateLimitStore.delete(key);
    entry = undefined;
  }

  if (!entry) {
    // First export
    rateLimitStore.set(key, {
      count: 1,
      resetAt: now + HOUR_MS,
    });
    return true;
  }

  if (entry.count >= MAX_EXPORTS_PER_HOUR) {
    return false;
  }

  entry.count += 1;
  return true;
}

/**
 * Get remaining exports for user.
 */
export function getRemainingExports(userId: string): number {
  const entry = rateLimitStore.get(userId);
  if (!entry || Date.now() >= entry.resetAt) {
    return MAX_EXPORTS_PER_HOUR;
  }
  return Math.max(0, MAX_EXPORTS_PER_HOUR - entry.count);
}

/**
 * Per-user daily IPFS pin quota (#1508).
 * Returns true if the user is still under their daily limit, false if exceeded.
 * Override the limit with MAX_IPFS_PINS_PER_DAY.
 */
export function checkPinRateLimit(userId: string): boolean {
  const now = Date.now();
  const key = `pin:${userId}`;
  const entry = rateLimitStore.get(key);

  if (!entry || now >= entry.resetAt) {
    rateLimitStore.set(key, { count: 1, resetAt: now + DAY_MS });
    return true;
  }
  if (entry.count >= MAX_PINS_PER_DAY) {
    return false;
  }
  entry.count += 1;
  return true;
}

/**
 * Per-IP rate limit for the unauthenticated error log endpoint (#1977).
 * Returns true if the IP is still under its per-minute limit, false if exceeded.
 * Override the limit with MAX_ERROR_LOGS_PER_MINUTE.
 */
export function checkErrorLogRateLimit(ip: string): boolean {
  const now = Date.now();
  const key = `error-log:${ip}`;
  const entry = rateLimitStore.get(key);

  if (!entry || now >= entry.resetAt) {
    rateLimitStore.set(key, { count: 1, resetAt: now + 60 * 1000 });
    return true;
  }
  if (entry.count >= MAX_ERROR_LOGS_PER_MINUTE) {
    return false;
  }
  entry.count += 1;
  return true;
}

/**
 * Per-IP limiter for unauthenticated route handlers. Returns a 429 response
 * (with Retry-After) when the caller is over `limit` requests per `windowMs`,
 * or null when the request may proceed.
 */
export function rateLimit(
  req: { headers: Headers },
  opts: { limit: number; windowMs: number; key: string },
): NextResponse | null {
  const ip = getClientIp(req.headers);
  const result = checkRate(`${opts.key}:${ip}`, opts.limit, Math.ceil(opts.windowMs / 1000));
  if (result.allowed) return null;
  return NextResponse.json(
    { error: 'Too many requests' },
    { status: 429, headers: { 'Retry-After': String(result.retryAfter) } },
  );
}

/**
 * Client-safe idempotency key generation for payment/escrow retries (#2000).
 * Kept separate from ./idempotency (server cache, imports Redis) so client
 * components do not pull server code into the bundle.
 */
export function generateIdempotencyKey(prefix = 'escrow-release'): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 12);
  return `${prefix}-${timestamp}-${random}`;
}

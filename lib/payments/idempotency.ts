/**
 * Idempotency support for payment mutations.
 *
 * Every payment mutation must supply an `Idempotency-Key` header. Results are
 * stored keyed by that value so retries replay the original response instead
 * of creating duplicate payments.
 */

export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';

export class MissingIdempotencyKeyError extends Error {
  constructor() {
    super('Missing required Idempotency-Key header');
    this.name = 'MissingIdempotencyKeyError';
  }
}

export interface StoredIdempotentResult<T = unknown> {
  status: number;
  body: T;
  createdAt: number;
}

export interface IdempotencyStore {
  get<T = unknown>(key: string): Promise<StoredIdempotentResult<T> | undefined>;
  set<T = unknown>(key: string, result: StoredIdempotentResult<T>): Promise<void>;
}

/**
 * In-memory store used as the default backing store. Suitable for a single
 * process; swap in a persistent implementation for multi-instance deploys.
 */
export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly entries = new Map<string, StoredIdempotentResult>();

  async get<T = unknown>(key: string): Promise<StoredIdempotentResult<T> | undefined> {
    return this.entries.get(key) as StoredIdempotentResult<T> | undefined;
  }

  async set<T = unknown>(key: string, result: StoredIdempotentResult<T>): Promise<void> {
    this.entries.set(key, result);
  }
}

const defaultStore = new InMemoryIdempotencyStore();

export function getIdempotencyStore(): IdempotencyStore {
  return defaultStore;
}

/**
 * Extract and validate the `Idempotency-Key` header from a request.
 * Throws `MissingIdempotencyKeyError` when the header is absent or blank.
 */
export function requireIdempotencyKey(headers: Headers | Record<string, string | string[] | undefined>): string {
  let raw: string | null | undefined;

  if (typeof (headers as Headers).get === 'function') {
    raw = (headers as Headers).get(IDEMPOTENCY_KEY_HEADER);
  } else {
    const record = headers as Record<string, string | string[] | undefined>;
    const value = record[IDEMPOTENCY_KEY_HEADER] ?? record['Idempotency-Key'];
    raw = Array.isArray(value) ? value[0] : value;
  }

  const key = raw?.trim();
  if (!key) {
    throw new MissingIdempotencyKeyError();
  }
  return key;
}

/**
 * Execute a payment mutation at most once per idempotency key. If a result was
 * already stored for the key, the stored response is returned without running
 * the mutation again.
 */
export async function withIdempotency<T>(
  key: string,
  operation: () => Promise<{ status: number; body: T }>,
  store: IdempotencyStore = getIdempotencyStore(),
): Promise<{ status: number; body: T; replayed: boolean }> {
  const existing = await store.get<T>(key);
  if (existing) {
    return { status: existing.status, body: existing.body, replayed: true };
  }

  const result = await operation();
  await store.set<T>(key, {
    status: result.status,
    body: result.body,
    createdAt: Date.now(),
  });
  return { status: result.status, body: result.body, replayed: false };
}

/**
 * Generate a client-side idempotency key for safe payment/escrow retries (Issue #2000).
 */
export function generateIdempotencyKey(prefix = 'escrow-release'): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 12);
  return `${prefix}-${timestamp}-${random}`;
}

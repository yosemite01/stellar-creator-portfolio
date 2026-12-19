/**
 * Consolidated Redis-backed Soroban Sequence Manager (Issue #1728)
 * Unifies SequenceManager class and free async functions behind a single Redis allocator.
 */

import { getRedisClient } from '@/lib/storage/redis';

export interface SequenceLock {
  accountId: string;
  lockedAt: Date;
  lockedBy: string;
  sequence: bigint;
  expiresAt: Date;
}

export interface AcquireSequenceOptions {
  fetchNetworkSequence?: () => Promise<bigint>;
  maxRetries?: number;
}

const inMemorySequences = new Map<string, bigint>();
const initPromises = new Map<string, Promise<void>>();

export async function allocateSequence(
  accountId: string,
  fetchNetwork?: () => Promise<bigint>,
): Promise<bigint> {
  const redis = getRedisClient();
  const key = `soroban:sequence:${accountId}`;
  if (redis) {
    const exists = await redis.exists(key);
    if (!exists && fetchNetwork) {
      let pending = initPromises.get(accountId);
      if (!pending) {
        pending = (async () => {
          try {
            const netSeq = await fetchNetwork();
            await redis.set(key, netSeq.toString(), 'NX');
          } catch {
            // Continue with counter if network fetch fails
          } finally {
            initPromises.delete(accountId);
          }
        })();
        initPromises.set(accountId, pending);
      }
      await pending;
    }
    const next = await redis.incr(key);
    return BigInt(next);
  }

  // Monotonic per-account fallback when Redis is unavailable
  if (!inMemorySequences.has(accountId) && fetchNetwork) {
    let pending = initPromises.get(accountId);
    if (!pending) {
      pending = (async () => {
        try {
          const netSeq = await fetchNetwork();
          if (!inMemorySequences.has(accountId)) {
            inMemorySequences.set(accountId, netSeq);
          }
        } catch {
          // Fall through to default initialization
        } finally {
          initPromises.delete(accountId);
        }
      })();
      initPromises.set(accountId, pending);
    }
    await pending;
  }

  const current = inMemorySequences.get(accountId) ?? BigInt(Date.now()) * 1000n;
  const next = current + 1n;
  inMemorySequences.set(accountId, next);
  return next;
}

export class SequenceManager {
  constructor(public accountId: string) {}

  async getNextSequence(): Promise<bigint> {
    return allocateSequence(this.accountId);
  }
}

const managers = new Map<string, SequenceManager>();

export function getSequenceManager(accountId: string): SequenceManager {
  if (!managers.has(accountId)) {
    managers.set(accountId, new SequenceManager(accountId));
  }
  return managers.get(accountId)!;
}

export function clearSequenceManagers(): void {
  managers.clear();
  inMemorySequences.clear();
  initPromises.clear();
}

export async function acquireSequence(
  accountId: string,
  opts?: AcquireSequenceOptions,
): Promise<bigint> {
  return allocateSequence(accountId, opts?.fetchNetworkSequence);
}

export async function markSequenceUsed(_accountId: string, _sequence: bigint): Promise<void> {}
export async function releaseSequenceBack(_accountId: string, _sequence: bigint): Promise<void> {}
export async function purgeStaleReservations(_accountId: string): Promise<number> { return 0; }

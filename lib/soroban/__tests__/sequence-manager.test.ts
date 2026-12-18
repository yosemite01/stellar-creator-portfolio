import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRedis = {
  exists: vi.fn(),
  set: vi.fn(),
  incr: vi.fn(),
};

let activeRedis: typeof mockRedis | null = null;

vi.mock('@/lib/storage/redis', () => ({
  getRedisClient: () => activeRedis,
}));

import {
  acquireSequence,
  allocateSequence,
  clearSequenceManagers,
  getSequenceManager,
} from '../sequence-manager';

describe('sequence-manager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearSequenceManagers();
    activeRedis = null;
  });

  it('never reuses a sequence number across parallel in-memory allocations', async () => {
    const accountId = 'GACCOUNT_PARALLEL_MEM';
    const fetchNetwork = vi.fn().mockResolvedValue(100n);

    const results = await Promise.all(
      Array.from({ length: 25 }, () =>
        acquireSequence(accountId, { fetchNetworkSequence: fetchNetwork }),
      ),
    );

    const unique = new Set(results);
    expect(unique.size).toBe(25);
    expect(fetchNetwork).toHaveBeenCalledTimes(1);
    expect(results[0]).toBe(101n);
    expect(results[results.length - 1]).toBe(125n);
  });

  it('never reuses a sequence number across parallel Redis allocations', async () => {
    let counter = 0;
    activeRedis = mockRedis;
    mockRedis.exists.mockImplementation(async () => (counter > 0 ? 1 : 0));
    mockRedis.set.mockImplementation(async (_k: string, val: string) => {
      if (counter === 0) counter = Number(val);
      return 'OK';
    });
    mockRedis.incr.mockImplementation(async () => {
      counter += 1;
      return counter;
    });

    const accountId = 'GACCOUNT_PARALLEL_REDIS';
    const fetchNetwork = vi.fn().mockResolvedValue(500n);

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        allocateSequence(accountId, fetchNetwork),
      ),
    );

    const unique = new Set(results);
    expect(unique.size).toBe(20);
    expect(Math.min(...results.map(Number))).toBe(501);
    expect(Math.max(...results.map(Number))).toBe(520);
  });

  it('isolates sequences per account via getSequenceManager', async () => {
    const mgrA = getSequenceManager('GACCOUNT_A');
    const mgrB = getSequenceManager('GACCOUNT_B');

    const [a1, a2, b1] = await Promise.all([
      mgrA.getNextSequence(),
      mgrA.getNextSequence(),
      mgrB.getNextSequence(),
    ]);

    expect(a2).toBe(a1 + 1n);
    expect(b1).toBeGreaterThan(0n);
  });
});

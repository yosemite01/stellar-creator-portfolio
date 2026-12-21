import {
  computeNextInterval,
  getPollState,
  isTerminalState,
  resetPollState,
  runSep24Poller,
} from '@/server/jobs/sep24-poller';

jest.mock('@/lib/prisma', () => ({
  prisma: {
    sep24Transaction: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  },
}));

jest.mock('@/lib/stellar/sep24', () => ({
  sep24: {
    getTransaction: jest.fn(),
  },
}));

import { prisma } from '@/lib/prisma';
import { sep24 } from '@/lib/stellar/sep24';

const mockedPrisma = prisma as unknown as {
  sep24Transaction: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
  };
};
const mockedSep24 = sep24 as unknown as { getTransaction: jest.Mock };

describe('sep24-poller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetPollState('tx-1');
  });

  it('treats completed, error, and refunded as terminal states', () => {
    expect(isTerminalState('completed')).toBe(true);
    expect(isTerminalState('error')).toBe(true);
    expect(isTerminalState('refunded')).toBe(true);
    expect(isTerminalState('pending')).toBe(false);
  });

  it('grows the polling interval with backoff and caps it', () => {
    const first = computeNextInterval(0);
    const second = computeNextInterval(1);
    const third = computeNextInterval(2);
    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);
    expect(computeNextInterval(100)).toBeLessThanOrEqual(5 * 60_000);
  });

  it('stops polling when a transaction reaches a terminal state', async () => {
    mockedPrisma.sep24Transaction.findMany.mockResolvedValue([{ id: 'tx-1' }]);
    mockedPrisma.sep24Transaction.findUnique.mockResolvedValue({
      id: 'tx-1',
      status: 'pending',
      anchorTransactionId: 'anchor-1',
    });
    mockedSep24.getTransaction.mockResolvedValue({ status: 'completed' });

    await runSep24Poller();

    expect(mockedPrisma.sep24Transaction.update).toHaveBeenCalledWith({
      where: { id: 'tx-1' },
      data: { status: 'completed' },
    });
    expect(getPollState('tx-1')).toBeUndefined();
  });

  it('backs off subsequent polls for a still-pending transaction', async () => {
    mockedPrisma.sep24Transaction.findMany.mockResolvedValue([{ id: 'tx-1' }]);
    mockedPrisma.sep24Transaction.findUnique.mockResolvedValue({
      id: 'tx-1',
      status: 'pending',
      anchorTransactionId: 'anchor-1',
    });
    mockedSep24.getTransaction.mockResolvedValue({ status: 'pending' });

    await runSep24Poller();
    const state = getPollState('tx-1');
    expect(state?.attempts).toBe(1);
    expect(state?.nextPollAt).toBeGreaterThan(Date.now());

    // Immediate re-poll should be skipped due to backoff.
    mockedSep24.getTransaction.mockClear();
    await runSep24Poller();
    expect(mockedSep24.getTransaction).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockTransactionQueue, mockSorobanTransaction, mockPrisma } = vi.hoisted(() => {
  const mockTransactionQueue = {
  findFirst: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  groupBy: vi.fn(),
};

const mockSorobanTransaction = {
  create: vi.fn(),
};

const mockPrisma = {
  transactionQueue: mockTransactionQueue,
  sorobanTransaction: mockSorobanTransaction,
  sequencePool: { groupBy: vi.fn().mockResolvedValue([]) },
  $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
};
  return { mockTransactionQueue, mockSorobanTransaction, mockPrisma };
});

vi.mock('@/lib/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('@/lib/storage/redis', () => ({
  getRedisClient: () => null,
}));

vi.mock('@/server/stellar/client', () => ({
  stellarClient: {
    rpc: {
      getAccount: vi.fn().mockResolvedValue({
        sequenceNumber: () => '100',
      }),
    },
  },
}));

const mockInvokeContractMethod = vi.fn();
vi.mock('@/server/stellar/contract', () => ({
  contractService: {
    invokeContractMethod: (...args: unknown[]) => mockInvokeContractMethod(...args),
  },
}));

import { clearSequenceManagers } from '../sequence-manager';
import {
  drainAccount,
  recoverStaleTransactions,
  setDrainerSigner,
} from '../transaction-queue-drainer';

describe('transaction-queue-drainer crash recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearSequenceManagers();
    setDrainerSigner(async () => ({
      publicKey: 'GACCOUNT_TEST',
      sign: vi.fn(),
    }) as never);
  });

  it('persists submitting transition before RPC submission and confirms on success', async () => {
    const tx = {
      id: 'tx-1',
      accountId: 'GACCOUNT_TEST',
      contractId: 'CCONTRACT',
      method: 'transfer',
      args: ['a', 'b'],
      attempts: 0,
      maxAttempts: 5,
      status: 'pending',
    };

    mockTransactionQueue.findFirst.mockResolvedValueOnce(tx);
    mockTransactionQueue.update.mockResolvedValue({});
    mockSorobanTransaction.create.mockResolvedValue({});
    mockInvokeContractMethod.mockResolvedValueOnce('0xhash123');

    await drainAccount('GACCOUNT_TEST');

    // First update must transition to 'submitting' before RPC completes
    expect(mockTransactionQueue.update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { id: 'tx-1' },
        data: expect.objectContaining({
          status: 'submitting',
          attempts: 1,
        }),
      }),
    );

    // Second update transitions to 'confirmed' with txHash
    expect(mockTransactionQueue.update).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: 'tx-1' },
        data: expect.objectContaining({
          status: 'confirmed',
          txHash: '0xhash123',
        }),
      }),
    );
  });

  it('recovers crashed mid-submit transactions back to pending on startup', async () => {
    mockTransactionQueue.findMany.mockResolvedValueOnce([
      {
        id: 'tx-crashed',
        accountId: 'GACCOUNT_TEST',
        status: 'submitting',
        txHash: null,
        sequence: 101n,
        attempts: 1,
        maxAttempts: 5,
        submittedAt: new Date(Date.now() - 60_000),
      },
    ]);
    mockTransactionQueue.update.mockResolvedValue({});

    const summary = await recoverStaleTransactions(30_000);

    expect(summary).toEqual({ requeued: 1, failed: 0, confirmed: 0 });
    expect(mockTransactionQueue.update).toHaveBeenCalledWith({
      where: { id: 'tx-crashed' },
      data: expect.objectContaining({
        status: 'pending',
      }),
    });
  });

  it('marks crashed transactions as failed when maxAttempts is exhausted', async () => {
    mockTransactionQueue.findMany.mockResolvedValueOnce([
      {
        id: 'tx-exhausted',
        accountId: 'GACCOUNT_TEST',
        status: 'submitting',
        txHash: null,
        sequence: 102n,
        attempts: 5,
        maxAttempts: 5,
        submittedAt: new Date(Date.now() - 60_000),
      },
    ]);
    mockTransactionQueue.update.mockResolvedValue({});

    const summary = await recoverStaleTransactions(30_000);

    expect(summary).toEqual({ requeued: 0, failed: 1, confirmed: 0 });
    expect(mockTransactionQueue.update).toHaveBeenCalledWith({
      where: { id: 'tx-exhausted' },
      data: expect.objectContaining({
        status: 'failed',
      }),
    });
  });

  it('reconciles crashed transactions that already recorded a txHash to confirmed', async () => {
    mockTransactionQueue.findMany.mockResolvedValueOnce([
      {
        id: 'tx-hashed',
        accountId: 'GACCOUNT_TEST',
        status: 'submitting',
        txHash: '0xalready_submitted',
        sequence: 103n,
        attempts: 1,
        maxAttempts: 5,
        submittedAt: new Date(Date.now() - 60_000),
        confirmedAt: null,
      },
    ]);
    mockTransactionQueue.update.mockResolvedValue({});

    const summary = await recoverStaleTransactions(30_000);

    expect(summary).toEqual({ requeued: 0, failed: 0, confirmed: 1 });
    expect(mockTransactionQueue.update).toHaveBeenCalledWith({
      where: { id: 'tx-hashed' },
      data: expect.objectContaining({
        status: 'confirmed',
      }),
    });
  });
});

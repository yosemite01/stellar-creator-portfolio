import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ChannelAccountPool, BalanceAlert } from '../lib/soroban/channel-accounts';
import { Keypair } from '@stellar/stellar-sdk';

// Mock Horizon server
vi.mock('@stellar/stellar-sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stellar/stellar-sdk')>();
  return {
    ...actual,
    Horizon: {
      // Vitest 4 needs a constructible implementation (not an arrow fn).
      Server: vi.fn().mockImplementation(function () {
        return { loadAccount: vi.fn(), submitTransaction: vi.fn() };
      }),
    },
  };
});

describe('ChannelAccountPool', () => {
  const treasuryKeypair = Keypair.random();
  const channelKeypair = Keypair.random();

  const baseConfig = {
    lowBalanceThreshold: 1_000_000,
    targetBalance: 5_000_000,
    maxTopUpPerAccount: 10_000_000,
    maxTotalTopUp: 50_000_000,
    topUpWindowMs: 60_000,
    treasurySecret: treasuryKeypair.secret(),
    horizonUrl: 'https://horizon-testnet.stellar.org',
    networkPassphrase: 'Test SDF Network ; September 2015',
  };

  it('emits a low balance alert when balance is below threshold', async () => {
    const pool = new ChannelAccountPool(baseConfig);
    pool.addAccount(channelKeypair.secret());

    const alerts: BalanceAlert[] = [];
    pool.onAlert((a) => alerts.push(a));

    // Mock fetchBalance to return low balance
    vi.spyOn(pool, 'fetchBalance').mockResolvedValue(500_000);
    // Mock sendPayment via private method access
    (pool as any).sendPayment = vi.fn().mockResolvedValue(undefined);

    await pool.monitorAndTopUp();

    expect(alerts).toHaveLength(1);
    expect(alerts[0].publicKey).toBe(channelKeypair.publicKey());
    expect(alerts[0].balance).toBe(500_000);
    expect(alerts[0].threshold).toBe(1_000_000);
  });

  it('auto-tops up from treasury within limits', async () => {
    const pool = new ChannelAccountPool(baseConfig);
    pool.addAccount(channelKeypair.secret());

    vi.spyOn(pool, 'fetchBalance').mockResolvedValue(500_000);
    const sendPaymentSpy = vi.fn().mockResolvedValue(undefined);
    (pool as any).sendPayment = sendPaymentSpy;

    const results = await pool.monitorAndTopUp();

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(true);
    expect(results[0].amount).toBe(4_500_000); // target - balance
    expect(sendPaymentSpy).toHaveBeenCalledWith(channelKeypair.publicKey(), 4_500_000);
  });

  it('enforces per-account top-up limit', async () => {
    const pool = new ChannelAccountPool({
      ...baseConfig,
      maxTopUpPerAccount: 1_000_000,
    });
    pool.addAccount(channelKeypair.secret());

    vi.spyOn(pool, 'fetchBalance').mockResolvedValue(500_000);
    const sendPaymentSpy = vi.fn().mockResolvedValue(undefined);
    (pool as any).sendPayment = sendPaymentSpy;

    const results = await pool.monitorAndTopUp();

    expect(results[0].amount).toBe(1_000_000); // capped at per-account limit
  });

  it('does not top up when balance is above threshold', async () => {
    const pool = new ChannelAccountPool(baseConfig);
    pool.addAccount(channelKeypair.secret());

    vi.spyOn(pool, 'fetchBalance').mockResolvedValue(2_000_000);
    const sendPaymentSpy = vi.fn().mockResolvedValue(undefined);
    (pool as any).sendPayment = sendPaymentSpy;

    const results = await pool.monitorAndTopUp();

    expect(results).toHaveLength(0);
    expect(sendPaymentSpy).not.toHaveBeenCalled();
  });
});

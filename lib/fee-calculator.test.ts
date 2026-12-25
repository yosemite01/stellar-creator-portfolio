import { describe, it, expect } from 'vitest';
import {
  calculateFees,
  formatFeeBreakdown,
  PLATFORM_FEE_BPS,
  PLATFORM_FEE_CAP,
  NETWORK_FEE_XLM,
  MAX_FEE_BPS,
  assertValidFeeBps,
  computeFee,
  computeNet,
  computeMaxFee,
  buildDepositWithMaxFeeArgs,
} from './fee-calculator';
import sharedFeeVectors from '../fixtures/fee-vectors.json';

describe('calculateFees', () => {
  it('returns zero breakdown for zero amount', () => {
    const result = calculateFees(0);
    expect(result.platformFee).toBe(0);
    expect(result.netAmount).toBe(0);
    expect(result.effectiveRate).toBe('0.00%');
  });

  it('returns zero breakdown for negative amount', () => {
    const result = calculateFees(-100);
    expect(result.platformFee).toBe(0);
    expect(result.netAmount).toBe(0);
  });

  it('applies 2.5% fee on small amounts', () => {
    const result = calculateFees(1000);
    expect(result.platformFee).toBeCloseTo(25, 5);
    expect(result.netAmount).toBeCloseTo(975, 5);
    expect(result.effectiveRate).toBe('2.50%');
  });

  it('caps platform fee at PLATFORM_FEE_CAP', () => {
    // 2.5% of 30000 = 750, but cap is 500
    const result = calculateFees(30_000);
    expect(result.platformFee).toBe(PLATFORM_FEE_CAP);
    expect(result.netAmount).toBe(30_000 - PLATFORM_FEE_CAP);
  });

  it('fee is exactly at cap boundary (20000 USDC → 2.5% = 500)', () => {
    const result = calculateFees(20_000);
    expect(result.platformFee).toBe(500);
    expect(result.effectiveRate).toBe('2.50%');
  });

  it('includes network fee for single operation', () => {
    const result = calculateFees(1000, undefined, 1);
    expect(result.networkFeeXlm).toBe(NETWORK_FEE_XLM);
  });

  it('scales network fee with operation count', () => {
    const result = calculateFees(1000, undefined, 3);
    expect(result.networkFeeXlm).toBeCloseTo(NETWORK_FEE_XLM * 3, 10);
  });

  it('grossAmount is preserved in breakdown', () => {
    const result = calculateFees(5000);
    expect(result.grossAmount).toBe(5000);
  });

  it('netAmount + platformFee === grossAmount', () => {
    for (const amount of [100, 1000, 10_000, 50_000]) {
      const r = calculateFees(amount);
      expect(r.netAmount + r.platformFee).toBeCloseTo(r.grossAmount, 5);
    }
  });

  it('PLATFORM_FEE_BPS constant is 250', () => {
    expect(PLATFORM_FEE_BPS).toBe(250);
  });

  it('PLATFORM_FEE_CAP constant is 500', () => {
    expect(PLATFORM_FEE_CAP).toBe(500);
  });
});

describe('formatFeeBreakdown', () => {
  it('includes all breakdown fields in output', () => {
    const breakdown = calculateFees(2000);
    const text = formatFeeBreakdown(breakdown);
    expect(text).toContain('Gross:');
    expect(text).toContain('Platform fee');
    expect(text).toContain('Net to payee:');
    expect(text).toContain('Network fee:');
    expect(text).toContain('XLM');
  });

  it('uses provided currency label', () => {
    const breakdown = calculateFees(1000);
    const text = formatFeeBreakdown(breakdown, 'USDC');
    expect(text).toContain('USDC');
  });
});

describe('aligned contract fee calculation (core/src/fee.rs)', () => {
  it('enforces MAX_FEE_BPS ceiling of 1000 (10%)', () => {
    expect(MAX_FEE_BPS).toBe(1000);
    expect(() => assertValidFeeBps(1000)).not.toThrow();
    expect(() => assertValidFeeBps(1001)).toThrow('Fee must be an integer between 0 and 1000 basis points (10%)');
    expect(() => assertValidFeeBps(-1)).toThrow();
    expect(() => assertValidFeeBps(1.5)).toThrow();
  });

  it('computes fee and net correctly for standard amounts', () => {
    expect(computeFee(1000, 250)).toBe(25n);
    expect(computeNet(1000, 250)).toBe(975n);
    expect(computeFee(10_000, 1000)).toBe(1000n);
    expect(computeNet(10_000, 1000)).toBe(9000n);
  });

  it('passes all shared test vectors identically to Rust contract', () => {
    for (const vector of sharedFeeVectors) {
      const fee = computeFee(vector.amount, vector.feeBps);
      const net = computeNet(vector.amount, vector.feeBps);
      expect(fee).toBe(BigInt(vector.expectedFee));
      expect(net).toBe(BigInt(vector.amount - vector.expectedFee));
    }
  });
});


// ── #1724: max fee embedded in deposits ──────────────────────────────────────

describe('computeMaxFee', () => {
  it('defaults to exactly the quoted fee', () => {
    expect(computeMaxFee(25n)).toBe(25n);
  });

  it('adds a rounded-up tolerance', () => {
    expect(computeMaxFee(25n, 1_000)).toBe(28n); // 25 + ceil(2.5)
    expect(computeMaxFee(1n, 1)).toBe(2n);
  });

  it('rejects invalid input', () => {
    expect(() => computeMaxFee(-1n)).toThrow();
    expect(() => computeMaxFee(25n, -1)).toThrow();
    expect(() => computeMaxFee(25n, 10_001)).toThrow();
    expect(() => computeMaxFee(25n, 1.5)).toThrow();
  });
});

describe('buildDepositWithMaxFeeArgs', () => {
  const base = {
    bounty_id: 1n,
    payer: 'GPAYER',
    payee: 'GPAYEE',
    amount: 1_000n,
    token: 'CTOKEN',
    release_condition: { tag: 'OnCompletion' as const },
  };

  it('includes max_fee in the transaction args', () => {
    const args = buildDepositWithMaxFeeArgs(base, 25n);
    expect(args.max_fee).toBe(25n);
    expect(args.amount).toBe(1_000n);
  });

  it('rejects non-positive amounts', () => {
    expect(() => buildDepositWithMaxFeeArgs({ ...base, amount: 0n }, 0n)).toThrow();
  });
});

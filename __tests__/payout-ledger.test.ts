import { beforeEach, describe, expect, it } from 'vitest';
import {
  assertEntriesBalanced,
  assertLedgerBalanced,
  getLedgerEntries,
  reconcileLedger,
  recordBalancedMovements,
  recordMovement,
  resetLedger,
  type LedgerEntry,
} from '@/lib/payouts/ledger';

function entry(type: LedgerEntry['type'], amount: number): LedgerEntry {
  return {
    id: `e-${type}-${amount}`,
    createdAt: new Date().toISOString(),
    account: type === 'DEBIT' ? 'CLIENT_ESCROW' : 'FREELANCER_PAYABLE',
    type,
    amount,
    currency: 'USDC',
    description: 'test',
    referenceId: 'payout_x',
  };
}

describe('payout ledger double-entry invariants (#1963)', () => {
  beforeEach(() => resetLedger());

  it('records a balanced debit/credit pair for a movement', () => {
    recordMovement('CLIENT_ESCROW', 'FREELANCER_PAYABLE', 1000, 'USDC', 'payout', 'payout_1');
    const entries = getLedgerEntries('payout_1');
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.type).sort()).toEqual(['CREDIT', 'DEBIT']);
    expect(() => assertLedgerBalanced()).not.toThrow();
  });

  it('rejects non-positive and non-finite amounts without writing', () => {
    expect(() => recordMovement('CLIENT_ESCROW', 'PLATFORM_FEE', 0, 'USDC', 'x', 'p')).toThrow();
    expect(() => recordMovement('CLIENT_ESCROW', 'PLATFORM_FEE', NaN, 'USDC', 'x', 'p')).toThrow();
    expect(getLedgerEntries()).toHaveLength(0);
  });

  it('rejects an unbalanced entry set', () => {
    expect(() => assertEntriesBalanced([entry('DEBIT', 1000), entry('CREDIT', 999)])).toThrow(
      /imbalance/i,
    );
  });

  it('writes net + fee legs atomically and stays balanced', () => {
    recordBalancedMovements(
      'CLIENT_ESCROW',
      [
        { toAccount: 'FREELANCER_PAYABLE', amount: 900, description: 'net' },
        { toAccount: 'PLATFORM_FEE', amount: 100, description: 'fee' },
      ],
      'USDC',
      'payout_2',
    );
    expect(getLedgerEntries('payout_2')).toHaveLength(4);
    expect(reconcileLedger().balanced).toBe(true);
  });

  it('writes nothing when any leg is invalid', () => {
    expect(() =>
      recordBalancedMovements(
        'CLIENT_ESCROW',
        [
          { toAccount: 'FREELANCER_PAYABLE', amount: 900, description: 'net' },
          { toAccount: 'PLATFORM_FEE', amount: -1, description: 'fee' },
        ],
        'USDC',
        'payout_3',
      ),
    ).toThrow();
    expect(getLedgerEntries('payout_3')).toHaveLength(0);
  });

  it('reconciliation reports per-currency totals and no imbalance for a clean ledger', () => {
    recordMovement('CLIENT_ESCROW', 'FREELANCER_PAYABLE', 500, 'USDC', 'a', 'p4');
    recordMovement('CLIENT_ESCROW', 'FREELANCER_PAYABLE', 250, 'XLM', 'b', 'p5');
    const result = reconcileLedger();
    expect(result.balanced).toBe(true);
    expect(result.imbalancedCurrencies).toHaveLength(0);
    expect(result.totals.USDC).toEqual({ debit: 500, credit: 500 });
  });
});

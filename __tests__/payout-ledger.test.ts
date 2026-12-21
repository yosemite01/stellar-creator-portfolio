import { describe, it, expect } from 'vitest';
import {
  createBalancedEntries,
  assertBalanced,
  reconcileLedger,
  type LedgerEntry,
} from '@/lib/payouts/ledger';

describe('payout ledger double-entry invariants', () => {
  it('creates balanced debit/credit entries for a payout', () => {
    const entries = createBalancedEntries({
      payoutId: 'payout_1',
      amount: 1000,
      debitAccount: 'payouts:clearing',
      creditAccount: 'creator:payable',
    });

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ direction: 'debit', amount: 1000 });
    expect(entries[1]).toMatchObject({ direction: 'credit', amount: 1000 });
    expect(() => assertBalanced(entries)).not.toThrow();
  });

  it('rejects an unbalanced entry set', () => {
    const unbalanced: LedgerEntry[] = [
      {
        payoutId: 'payout_2',
        account: 'payouts:clearing',
        direction: 'debit',
        amount: 1000,
      },
      {
        payoutId: 'payout_2',
        account: 'creator:payable',
        direction: 'credit',
        amount: 999,
      },
    ];

    expect(() => assertBalanced(unbalanced)).toThrow(/unbalanced/i);
  });

  it('rejects entries with non-positive amounts', () => {
    expect(() =>
      createBalancedEntries({
        payoutId: 'payout_3',
        amount: 0,
        debitAccount: 'payouts:clearing',
        creditAccount: 'creator:payable',
      }),
    ).toThrow();
  });

  it('reconciles a balanced ledger and reports no discrepancies', () => {
    const entries: LedgerEntry[] = [
      ...createBalancedEntries({
        payoutId: 'payout_4',
        amount: 500,
        debitAccount: 'payouts:clearing',
        creditAccount: 'creator:payable',
      }),
      ...createBalancedEntries({
        payoutId: 'payout_5',
        amount: 250,
        debitAccount: 'payouts:clearing',
        creditAccount: 'creator:payable',
      }),
    ];

    const result = reconcileLedger(entries);
    expect(result.balanced).toBe(true);
    expect(result.discrepancies).toHaveLength(0);
  });

  it('reconciliation detects an unbalanced payout group', () => {
    const entries: LedgerEntry[] = [
      {
        payoutId: 'payout_6',
        account: 'payouts:clearing',
        direction: 'debit',
        amount: 400,
      },
      {
        payoutId: 'payout_6',
        account: 'creator:payable',
        direction: 'credit',
        amount: 300,
      },
    ];

    const result = reconcileLedger(entries);
    expect(result.balanced).toBe(false);
    expect(result.discrepancies).toContainEqual(
      expect.objectContaining({ payoutId: 'payout_6' }),
    );
  });
});

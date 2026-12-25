import { describe, it, expect } from 'vitest';
import {
  earningsToCsv,
  filterTransactionsByDateRange,
  type EarningTransaction,
} from '@/lib/earnings-data';

function tx(id: string, date: string, amount: number): EarningTransaction {
  return {
    id,
    bountyId: `b-${id}`,
    bountyTitle: `Bounty ${id}`,
    clientName: 'Acme',
    amount,
    currency: 'XLM',
    usdEquivalent: amount / 10,
    date,
    status: 'completed',
    txHash: `hash-${id}`,
  };
}

const sample = [tx('1', '2024-01-01', 10), tx('2', '2024-02-15', 25), tx('3', '2024-03-31', 40)];

describe('earnings date range filter (#1988)', () => {
  it('filters entries within an inclusive date range', () => {
    const result = filterTransactionsByDateRange(sample, { startDate: '2024-01-01', endDate: '2024-02-15' });
    expect(result.map((e) => e.id)).toEqual(['1', '2']);
  });

  it('includes boundary dates', () => {
    const result = filterTransactionsByDateRange(sample, { startDate: '2024-02-15', endDate: '2024-03-31' });
    expect(result.map((e) => e.id)).toEqual(['2', '3']);
  });

  it('returns empty array when range excludes all entries', () => {
    expect(filterTransactionsByDateRange(sample, { startDate: '2025-01-01', endDate: '2025-12-31' })).toEqual([]);
  });

  it('returns all entries when no bounds are provided', () => {
    expect(filterTransactionsByDateRange(sample, {})).toEqual(sample);
  });
});

describe('earnings CSV export (#1988)', () => {
  it('has one row per filtered transaction after the header', () => {
    const filtered = filterTransactionsByDateRange(sample, { startDate: '2024-01-01', endDate: '2024-02-15' });
    const lines = earningsToCsv(filtered).trim().split('\n');
    expect(lines[0]).toBe('Date,Bounty,Client,Amount,Currency,USD Equivalent,Status,Transaction Hash');
    expect(lines).toHaveLength(filtered.length + 1);
    expect(lines[1].startsWith('2024-01-01,Bounty 1,Acme,10,XLM')).toBe(true);
  });

  it('quotes fields containing commas', () => {
    const csv = earningsToCsv([{ ...sample[0], clientName: 'Acme, Inc.' }]);
    expect(csv).toContain('"Acme, Inc."');
  });
});

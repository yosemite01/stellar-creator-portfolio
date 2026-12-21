import { describe, it, expect } from 'vitest';
import { filterEarningsByDateRange, earningsToCsv } from '@/lib/export-utils';
import type { EarningsEntry } from '@/lib/earnings-data';

const sample: EarningsEntry[] = [
  { id: '1', date: '2024-01-01', amount: 10, asset: 'XLM', source: 'tip' },
  { id: '2', date: '2024-02-15', amount: 25, asset: 'XLM', source: 'subscription' },
  { id: '3', date: '2024-03-31', amount: 40, asset: 'XLM', source: 'tip' },
];

describe('earnings date range filter', () => {
  it('filters entries within an inclusive date range', () => {
    const result = filterEarningsByDateRange(sample, '2024-01-01', '2024-02-15');
    expect(result.map((e) => e.id)).toEqual(['1', '2']);
  });

  it('includes boundary dates', () => {
    const result = filterEarningsByDateRange(sample, '2024-02-15', '2024-03-31');
    expect(result.map((e) => e.id)).toEqual(['2', '3']);
  });

  it('returns empty array when range excludes all entries', () => {
    const result = filterEarningsByDateRange(sample, '2025-01-01', '2025-12-31');
    expect(result).toEqual([]);
  });

  it('returns all entries when no bounds are provided', () => {
    expect(filterEarningsByDateRange(sample)).toEqual(sample);
  });
});

describe('earnings CSV export', () => {
  it('matches the filtered table rows', () => {
    const filtered = filterEarningsByDateRange(sample, '2024-01-01', '2024-02-15');
    const csv = earningsToCsv(filtered);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('id,date,amount,asset,source');
    expect(lines).toHaveLength(filtered.length + 1);
    expect(lines[1]).toBe('1,2024-01-01,10,XLM,tip');
    expect(lines[2]).toBe('2,2024-02-15,25,XLM,subscription');
  });

  it('produces header only for empty data', () => {
    const csv = earningsToCsv([]);
    expect(csv.trim()).toBe('id,date,amount,asset,source');
  });
});

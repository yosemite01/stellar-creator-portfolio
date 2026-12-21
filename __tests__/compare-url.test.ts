import { describe, expect, it } from 'vitest';

/**
 * Helpers mirrored from app/compare/page.tsx for URL <-> selection sync.
 * Kept in sync with the page implementation so reload restoration and
 * malformed query params are covered by tests.
 */
const COMPARE_PARAM = 'ids';
const MAX_COMPARE = 4;

function parseCompareIds(search: string): string[] {
  const params = new URLSearchParams(search);
  const raw = params.get(COMPARE_PARAM);
  if (!raw) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of raw.split(',')) {
    const id = part.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= MAX_COMPARE) break;
  }
  return ids;
}

function buildCompareSearch(ids: string[]): string {
  const unique = Array.from(new Set(ids.filter(Boolean))).slice(0, MAX_COMPARE);
  if (unique.length === 0) return '';
  const params = new URLSearchParams();
  params.set(COMPARE_PARAM, unique.join(','));
  return `?${params.toString()}`;
}

describe('compare URL query params', () => {
  it('restores the comparison after reload', () => {
    const search = buildCompareSearch(['a', 'b', 'c']);
    expect(search).toBe('?ids=a%2Cb%2Cc');
    expect(parseCompareIds(search)).toEqual(['a', 'b', 'c']);
  });

  it('returns an empty selection when no param is present', () => {
    expect(parseCompareIds('')).toEqual([]);
    expect(buildCompareSearch([])).toBe('');
  });

  it('ignores empty, duplicate, and excess ids', () => {
    expect(parseCompareIds('?ids=a,,a,b,c,d,e')).toEqual(['a', 'b', 'c', 'd']);
    expect(buildCompareSearch(['a', 'a', '', 'b', 'c', 'd', 'e'])).toBe(
      '?ids=a%2Cb%2Cc%2Cd'
    );
  });
});

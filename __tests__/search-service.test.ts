import { describe, it, expect } from 'vitest';
import {
  normalizeQuery,
  tokenize,
  levenshtein,
  fuzzyMatch,
  scoreDocument,
  rankResults,
  paginateResults,
} from '../lib/search-utils';

type Doc = { id: string; title: string; body: string; tags?: string[] };

const fixtures: Doc[] = [
  {
    id: '1',
    title: 'Stellar Lumens Wallet',
    body: 'A secure wallet for Stellar Lumens and XLM assets.',
    tags: ['wallet', 'stellar'],
  },
  {
    id: '2',
    title: 'Stellar Payment Gateway',
    body: 'Accept payments on the Stellar network with escrow support.',
    tags: ['payments', 'stellar'],
  },
  {
    id: '3',
    title: 'Creator Portfolio',
    body: 'Showcase your creative work and get paid in crypto.',
    tags: ['portfolio', 'creator'],
  },
  {
    id: '4',
    title: 'Escrow Milestones',
    body: 'Milestone-based escrow for freelance projects.',
    tags: ['escrow', 'milestones'],
  },
];

function search(query: string, docs: Doc[] = fixtures) {
  const tokens = tokenize(normalizeQuery(query));
  const scored = docs
    .map((doc) => ({
      doc,
      score: scoreDocument(doc, tokens),
    }))
    .filter((r) => r.score > 0);
  return rankResults(scored);
}

describe('search-utils normalization and tokenization', () => {
  it('normalizes queries by trimming and lowercasing', () => {
    expect(normalizeQuery('  Stellar Wallet  ')).toBe('stellar wallet');
  });

  it('tokenizes on whitespace and strips punctuation', () => {
    expect(tokenize('stellar, wallet!')).toEqual(['stellar', 'wallet']);
  });

  it('returns an empty token list for blank queries', () => {
    expect(tokenize(normalizeQuery('   '))).toEqual([]);
  });
});

describe('search relevance ranking', () => {
  it('ranks exact title matches first', () => {
    const results = search('Stellar Lumens Wallet');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].doc.id).toBe('1');
  });

  it('ranks title matches above body-only matches', () => {
    const results = search('escrow');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].doc.id).toBe('4');
  });

  it('returns no results for unrelated queries', () => {
    expect(search('quantum entanglement')).toEqual([]);
  });
});

describe('search typo tolerance', () => {
  it('computes Levenshtein distance correctly', () => {
    expect(levenshtein('stellar', 'stellar')).toBe(0);
    expect(levenshtein('stellar', 'stelar')).toBe(1);
    expect(levenshtein('wallet', 'wallett')).toBe(1);
  });

  it('matches tokens within the typo threshold', () => {
    expect(fuzzyMatch('stelar', 'stellar')).toBe(true);
    expect(fuzzyMatch('wallett', 'wallet')).toBe(true);
    expect(fuzzyMatch('xyz', 'stellar')).toBe(false);
  });

  it('finds results despite a typo in the query', () => {
    const results = search('stelar wallet');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].doc.id).toBe('1');
  });
});

describe('search pagination', () => {
  it('paginates results with correct page sizes', () => {
    const results = search('stellar');
    const page1 = paginateResults(results, 1, 1);
    const page2 = paginateResults(results, 2, 1);
    expect(page1.items).toHaveLength(1);
    expect(page2.items).toHaveLength(1);
    expect(page1.items[0].doc.id).not.toBe(page2.items[0].doc.id);
  });

  it('returns an empty page beyond the last page', () => {
    const results = search('stellar');
    const page = paginateResults(results, 99, 10);
    expect(page.items).toEqual([]);
  });

  it('reports total count and total pages', () => {
    const results = search('stellar');
    const page = paginateResults(results, 1, 1);
    expect(page.total).toBe(results.length);
    expect(page.totalPages).toBe(results.length);
  });
});

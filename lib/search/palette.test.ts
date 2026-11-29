import { describe, expect, it } from 'vitest';
import {
  groupPaletteItems,
  pushRecent,
  rankPaletteItems,
  readRecent,
  RECENT_KEY,
  scoreItem,
  scoreText,
  type PaletteItem,
} from './palette';

const items: PaletteItem[] = [
  { id: 'p:bounties', group: 'Pages', title: 'Bounties', href: '/bounties' },
  { id: 'p:creators', group: 'Pages', title: 'Creators', href: '/creators' },
  { id: 'c:alex', group: 'Creators', title: 'Alex Chen', subtitle: 'Product Designer', keywords: ['Figma', 'Design Systems'] },
  { id: 'b:1', group: 'Bounties', title: 'Brand Identity Design for Web3 Startup', subtitle: '$3,000', keywords: ['Branding', 'Logo Design'] },
  { id: 'a:theme', group: 'Actions', title: 'Toggle theme', keywords: ['dark', 'light'] },
];

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

describe('scoreText', () => {
  it('orders exact > prefix > word prefix > substring > subsequence', () => {
    const exact = scoreText('bounties', 'bounties');
    const prefix = scoreText('bounties board', 'boun');
    const word = scoreText('open bounties', 'boun');
    const sub = scoreText('rebound', 'boun');
    const fuzzy = scoreText('brand design', 'bdes');
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(sub);
    expect(sub).toBeGreaterThan(fuzzy);
    expect(fuzzy).toBeGreaterThan(0);
  });

  it('returns 0 when characters are missing or out of order', () => {
    expect(scoreText('alex', 'xz')).toBe(0);
    expect(scoreText('alex', 'xa')).toBe(0);
    expect(scoreText('anything', '')).toBe(0);
  });

  it('is case-insensitive on the text', () => {
    expect(scoreText('Alex Chen', 'alex')).toBe(80);
  });
});

describe('scoreItem', () => {
  it('matches keywords but discounts them below the title', () => {
    const byKeyword = scoreItem(items[2], 'figma');
    const byTitle = scoreItem(items[2], 'alex');
    expect(byKeyword).toBeGreaterThan(0);
    expect(byTitle).toBeGreaterThan(byKeyword);
  });

  it('requires every term to match', () => {
    expect(scoreItem(items[2], 'alex designer')).toBeGreaterThan(0);
    expect(scoreItem(items[2], 'alex rust')).toBe(0);
  });
});

describe('rankPaletteItems', () => {
  it('returns everything unranked for an empty query', () => {
    expect(rankPaletteItems(items, '   ')).toHaveLength(items.length);
  });

  it('puts the best match first and drops non-matches', () => {
    const out = rankPaletteItems(items, 'boun');
    expect(out[0].id).toBe('p:bounties');
    expect(out.find((i) => i.id === 'c:alex')).toBeUndefined();
  });

  it('caps results per group', () => {
    const many: PaletteItem[] = Array.from({ length: 20 }, (_, i) => ({
      id: `c:${i}`,
      group: 'Creators',
      title: `Designer ${i}`,
    }));
    expect(rankPaletteItems(many, 'designer', 4)).toHaveLength(4);
  });
});

describe('groupPaletteItems', () => {
  it('keeps a stable group order regardless of input order', () => {
    const groups = groupPaletteItems([items[3], items[0], items[4], items[2]]).map(([g]) => g);
    expect(groups).toEqual(['Actions', 'Pages', 'Creators', 'Bounties']);
  });
});

describe('recent selections', () => {
  it('pushes to the front, dedupes and caps at five', () => {
    const s = memoryStorage();
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'b']) pushRecent(s, id);
    expect(readRecent(s)).toEqual(['b', 'f', 'e', 'd', 'c']);
  });

  it('survives corrupt or hostile storage contents', () => {
    expect(readRecent(memoryStorage({ [RECENT_KEY]: '{not json' }))).toEqual([]);
    expect(readRecent(memoryStorage({ [RECENT_KEY]: '[1, "ok", null]' }))).toEqual(['ok']);
    expect(readRecent(undefined)).toEqual([]);
  });

  it('ignores storage that throws on write', () => {
    const s = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(pushRecent(s, 'x')).toEqual(['x']);
  });
});

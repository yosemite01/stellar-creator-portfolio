import { describe, expect, it } from 'vitest';
import {
  applyBoardFilters,
  collectCategories,
  collectSkills,
  countActiveFilters,
  countMatches,
  deleteSavedSearch,
  describeFilters,
  EMPTY_FILTERS,
  filtersFromParams,
  filtersToParams,
  matchesFilters,
  MAX_SAVED_SEARCHES,
  normalizeBounty,
  readMySkills,
  readSavedSearches,
  recommendBounties,
  SAVED_SEARCHES_KEY,
  saveSearch,
  writeMySkills,
  type BoardBounty,
  type BoardFilters,
} from './board';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 0, 15);

function b(over: Partial<BoardBounty> & { id: string }): BoardBounty {
  return {
    title: over.id,
    description: '',
    budget: 1000,
    currency: 'USD',
    category: 'Design',
    difficulty: 'intermediate',
    tags: [],
    skills: [],
    applicants: 5,
    deadline: NOW + 10 * DAY,
    postedAt: NOW - DAY,
    status: 'open',
    ...over,
  };
}

const list: BoardBounty[] = [
  b({ id: 'logo', title: 'Logo for DAO', budget: 3000, category: 'Brand', difficulty: 'advanced', skills: ['Figma', 'Logo Design'], applicants: 12, postedAt: NOW - 2 * DAY, deadline: NOW + 14 * DAY }),
  b({ id: 'docs', title: 'API docs', budget: 1500, category: 'Writing', skills: ['Markdown', 'Technical Writing'], applicants: 3, postedAt: NOW - 3 * DAY, deadline: NOW + 5 * DAY }),
  b({ id: 'ux', title: 'UX research', budget: 4000, category: 'Research', difficulty: 'expert', skills: ['User Testing'], tags: ['figma'], applicants: 6, postedAt: NOW - 5 * DAY, deadline: null }),
  b({ id: 'done', title: 'Finished thing', budget: 500, status: 'completed', skills: ['Figma'] }),
];

function f(over: Partial<BoardFilters>): BoardFilters {
  return { ...EMPTY_FILTERS, ...over };
}

describe('normalizeBounty', () => {
  it('handles seed rows', () => {
    const n = normalizeBounty({
      id: 'x',
      title: 't',
      description: 'd',
      budget: 10,
      currency: 'USD',
      category: 'C',
      difficulty: 'expert',
      tags: ['a'],
      requiredSkills: ['b'],
      applicants: 2,
      deadline: new Date(NOW),
      postedDate: new Date(NOW - DAY),
      status: 'in-progress',
    });
    expect(n).toMatchObject({ skills: ['b'], deadline: NOW, postedAt: NOW - DAY, status: 'in-progress' });
  });

  it('handles tRPC rows (uppercase status, createdAt, nullable fields)', () => {
    const n = normalizeBounty({
      id: 'y',
      title: 't',
      description: 'd',
      budget: 10,
      category: null,
      difficulty: null,
      tags: null,
      deadline: '2026-02-01T00:00:00Z',
      createdAt: '2026-01-01T00:00:00Z',
      status: 'IN_PROGRESS',
    });
    expect(n).toMatchObject({
      currency: 'USD',
      difficulty: 'intermediate',
      tags: [],
      skills: [],
      status: 'in-progress',
      postedAt: Date.parse('2026-01-01T00:00:00Z'),
    });
  });

  it('turns invalid dates into null', () => {
    expect(normalizeBounty({ id: 'z', title: '', description: '', budget: 0, deadline: 'nope' }).deadline).toBeNull();
  });
});

describe('collectors', () => {
  it('dedupes skills case-insensitively and puts the most requested first', () => {
    const skills = collectSkills(list);
    expect(skills.filter((s) => s.toLowerCase() === 'figma')).toHaveLength(1);
    expect(skills[0]).toBe('Figma'); // on logo, ux (as a tag) and done
    expect(skills.slice(1)).toEqual([...skills.slice(1)].sort((a, z) => a.localeCompare(z)));
  });

  it('lists categories sorted', () => {
    expect(collectCategories(list)).toEqual(['Brand', 'Design', 'Research', 'Writing']);
  });
});

describe('matchesFilters / applyBoardFilters', () => {
  it('matches every term of the text query across fields', () => {
    expect(applyBoardFilters(list, f({ q: 'markdown api' }), NOW).map((x) => x.id)).toEqual(['docs']);
    expect(applyBoardFilters(list, f({ q: 'markdown dao' }), NOW)).toHaveLength(0);
  });

  it('filters by several difficulties at once', () => {
    const ids = applyBoardFilters(list, f({ difficulties: ['advanced', 'expert'] }), NOW).map((x) => x.id);
    expect(ids.sort()).toEqual(['logo', 'ux']);
  });

  it('requires all selected skills, matching tags too and ignoring case', () => {
    expect(applyBoardFilters(list, f({ skills: ['FIGMA'] }), NOW).map((x) => x.id).sort()).toEqual(['done', 'logo', 'ux']);
    expect(applyBoardFilters(list, f({ skills: ['figma', 'logo design'] }), NOW).map((x) => x.id)).toEqual(['logo']);
  });

  it('applies an inclusive budget range', () => {
    expect(applyBoardFilters(list, f({ minBudget: 1500, maxBudget: 3000 }), NOW).map((x) => x.id).sort()).toEqual(['docs', 'logo']);
  });

  it('keeps only bounties due inside the window and drops unknown deadlines', () => {
    expect(applyBoardFilters(list, f({ dueWithinDays: 7 }), NOW).map((x) => x.id)).toEqual(['docs']);
    expect(matchesFilters(b({ id: 'past', deadline: NOW - DAY }), f({ dueWithinDays: 30 }), NOW)).toBe(false);
  });

  it('sorts by each option', () => {
    const ids = (sort: BoardFilters['sort']) => applyBoardFilters(list, f({ sort }), NOW).map((x) => x.id);
    expect(ids('budget-desc')[0]).toBe('ux');
    expect(ids('budget-asc')[0]).toBe('done');
    expect(ids('deadline').at(-1)).toBe('ux'); // null deadline last
    expect(ids('fewest-applicants')[0]).toBe('docs');
    expect(ids('newest')[0]).toBe('done');
  });
});

describe('countActiveFilters', () => {
  it('counts each active filter but not the sort', () => {
    expect(countActiveFilters(EMPTY_FILTERS)).toBe(0);
    expect(countActiveFilters(f({ q: 'x', difficulties: ['expert', 'advanced'], skills: ['a'], minBudget: 0, sort: 'deadline' }))).toBe(5);
  });
});

describe('URL round trip', () => {
  it('omits defaults and survives a round trip', () => {
    expect(filtersToParams(EMPTY_FILTERS).toString()).toBe('');
    const full = f({
      q: 'logo',
      difficulties: ['expert'],
      category: 'Brand Strategy',
      skills: ['Figma', 'Logo Design'],
      minBudget: 100,
      maxBudget: 5000,
      dueWithinDays: 14,
      sort: 'budget-desc',
    });
    expect(filtersFromParams(new URLSearchParams(filtersToParams(full).toString()))).toEqual(full);
  });

  it('drops malformed values instead of throwing', () => {
    const parsed = filtersFromParams(
      new URLSearchParams('difficulty=godlike,expert&min=-5&max=abc&due=0&sort=random&q=' + 'x'.repeat(500)),
    );
    expect(parsed.difficulties).toEqual(['expert']);
    expect(parsed.minBudget).toBeNull();
    expect(parsed.maxBudget).toBeNull();
    expect(parsed.dueWithinDays).toBeNull();
    expect(parsed.sort).toBe('newest');
    expect(parsed.q).toHaveLength(200);
  });

  it('describes filters for saved-search names', () => {
    expect(describeFilters(EMPTY_FILTERS)).toBe('All bounties');
    expect(describeFilters(f({ q: 'logo', minBudget: 500 }))).toBe('“logo” · $500–∞');
  });
});

function memoryStorage(initial: Record<string, string> = {}) {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

describe('saved searches', () => {
  it('saves newest first, dedupes by query and falls back to a generated name', () => {
    const s = memoryStorage();
    saveSearch(s, 'Design gigs', f({ category: 'Design' }), 1);
    saveSearch(s, '', f({ q: 'logo' }), 2);
    const out = saveSearch(s, 'Design (renamed)', f({ category: 'Design' }), 3);
    expect(out.map((x) => x.name)).toEqual(['Design (renamed)', '“logo”']);
    expect(readSavedSearches(s)).toEqual(out);
  });

  it('caps the list', () => {
    const s = memoryStorage();
    for (let i = 0; i < MAX_SAVED_SEARCHES + 3; i++) saveSearch(s, `s${i}`, f({ minBudget: i }), i + 1);
    expect(readSavedSearches(s)).toHaveLength(MAX_SAVED_SEARCHES);
  });

  it('deletes by id', () => {
    const s = memoryStorage();
    const [first] = saveSearch(s, 'a', f({ q: 'a' }), 1);
    saveSearch(s, 'b', f({ q: 'b' }), 2);
    expect(deleteSavedSearch(s, first.id).map((x) => x.name)).toEqual(['b']);
  });

  it('ignores corrupt or malformed entries', () => {
    expect(readSavedSearches(memoryStorage({ [SAVED_SEARCHES_KEY]: 'nope' }))).toEqual([]);
    const s = memoryStorage({
      [SAVED_SEARCHES_KEY]: JSON.stringify([{ id: 1 }, { id: 'ok', name: 'n', query: 'q=a', createdAt: 1 }]),
    });
    expect(readSavedSearches(s).map((x) => x.id)).toEqual(['ok']);
  });

  it('counts current matches for a saved search', () => {
    const s = memoryStorage();
    const [saved] = saveSearch(s, 'figma', f({ skills: ['Figma'] }), 1);
    expect(countMatches(list, saved, NOW)).toBe(3);
  });
});

describe('my skills', () => {
  it('stores a trimmed, de-duplicated list', () => {
    const s = memoryStorage();
    writeMySkills(s, [' Figma ', 'Figma', '', 'Markdown']);
    expect(readMySkills(s)).toEqual(['Figma', 'Markdown']);
  });
});

describe('recommendBounties', () => {
  it('returns nothing without skills', () => {
    expect(recommendBounties(list, [], 3, NOW)).toEqual([]);
  });

  it('only recommends open bounties with overlap, best coverage first', () => {
    const recs = recommendBounties(list, ['figma', 'Markdown', 'Technical Writing'], 5, NOW);
    const ids = recs.map((r) => r.bounty.id);
    expect(ids).not.toContain('done');
    expect(ids[0]).toBe('docs'); // full coverage, fewest applicants
    expect(recs[0].matched).toEqual(['Markdown', 'Technical Writing']);
    expect(recs[0].reasons).toContain('Few applicants so far');
  });

  it('skips bounties whose deadline has passed', () => {
    const expired = b({ id: 'old', skills: ['Figma'], deadline: NOW - DAY });
    expect(recommendBounties([expired], ['Figma'], 3, NOW)).toEqual([]);
  });

  it('respects the limit', () => {
    expect(recommendBounties(list, ['figma'], 1, NOW)).toHaveLength(1);
  });
});

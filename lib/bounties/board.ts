/**
 * Bounty board query model: filtering, sorting, URL round-tripping, saved
 * searches and skill-based recommendations.
 *
 * Everything here is pure so the board can filter on every keystroke and the
 * logic is covered by unit tests. Rows come either from the static seed list
 * or from the `bounties.list` tRPC query, so inputs are normalised first.
 */

export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced', 'expert'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const SORTS = ['newest', 'budget-desc', 'budget-asc', 'deadline', 'fewest-applicants'] as const;
export type BoardSort = (typeof SORTS)[number];

export const SORT_LABELS: Record<BoardSort, string> = {
  newest: 'Newest',
  'budget-desc': 'Highest budget',
  'budget-asc': 'Lowest budget',
  deadline: 'Deadline soonest',
  'fewest-applicants': 'Fewest applicants',
};

/** Deadline windows offered in the UI, in days. */
export const DEADLINE_WINDOWS = [7, 14, 30] as const;

export interface BoardBounty {
  id: string;
  title: string;
  description: string;
  budget: number;
  currency: string;
  category: string | null;
  difficulty: string;
  tags: string[];
  skills: string[];
  applicants?: number;
  /** Epoch ms, or null when unknown. */
  deadline: number | null;
  postedAt: number | null;
  status: string;
}

export interface BoardFilters {
  q: string;
  difficulties: Difficulty[];
  category: string | null;
  skills: string[];
  minBudget: number | null;
  maxBudget: number | null;
  /** Only bounties due within this many days (and not yet past). */
  dueWithinDays: number | null;
  sort: BoardSort;
}

export const EMPTY_FILTERS: BoardFilters = {
  q: '',
  difficulties: [],
  category: null,
  skills: [],
  minBudget: null,
  maxBudget: null,
  dueWithinDays: null,
  sort: 'newest',
};

type DateLike = Date | string | number | null | undefined;

function toMs(value: DateLike): number | null {
  if (value === null || value === undefined) return null;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** Loose input accepted from either the seed data or the tRPC list query. */
export interface RawBounty {
  id: string;
  title: string;
  description: string;
  budget: number;
  currency?: string | null;
  category?: string | null;
  difficulty?: string | null;
  tags?: string[] | null;
  requiredSkills?: string[] | null;
  applicants?: number;
  deadline?: DateLike;
  postedDate?: DateLike;
  createdAt?: DateLike;
  status?: string | null;
}

export function normalizeBounty(raw: RawBounty): BoardBounty {
  return {
    id: raw.id,
    title: raw.title,
    description: raw.description,
    budget: raw.budget,
    currency: raw.currency ?? 'USD',
    category: raw.category ?? null,
    difficulty: (raw.difficulty ?? 'intermediate').toLowerCase(),
    tags: raw.tags ?? [],
    skills: raw.requiredSkills ?? [],
    applicants: raw.applicants,
    deadline: toMs(raw.deadline),
    postedAt: toMs(raw.postedDate ?? raw.createdAt),
    // tRPC returns OPEN/IN_PROGRESS; the seed uses open/in-progress.
    status: (raw.status ?? 'open').toLowerCase().replace(/_/g, '-'),
  };
}

/**
 * All skills and tags across the board, de-duplicated case-insensitively.
 * Most-requested first (ties alphabetical), so short previews show what's in demand.
 */
export function collectSkills(bounties: BoardBounty[]): string[] {
  const seen = new Map<string, { label: string; count: number }>();
  for (const b of bounties) {
    const unique = new Set<string>();
    for (const s of [...b.skills, ...b.tags]) {
      const key = s.toLowerCase();
      if (unique.has(key)) continue;
      unique.add(key);
      const entry = seen.get(key);
      if (entry) entry.count += 1;
      else seen.set(key, { label: s, count: 1 });
    }
  }
  return Array.from(seen.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((e) => e.label);
}

export function collectCategories(bounties: BoardBounty[]): string[] {
  return Array.from(
    new Set(bounties.map((b) => b.category).filter((c): c is string => Boolean(c))),
  ).sort((a, b) => a.localeCompare(b));
}

function hasSkill(b: BoardBounty, skill: string): boolean {
  const s = skill.toLowerCase();
  return [...b.skills, ...b.tags].some((x) => x.toLowerCase() === s);
}

export function matchesFilters(b: BoardBounty, f: BoardFilters, now = Date.now()): boolean {
  if (f.difficulties.length > 0 && !f.difficulties.includes(b.difficulty as Difficulty)) return false;
  if (f.category && b.category !== f.category) return false;
  if (f.minBudget !== null && b.budget < f.minBudget) return false;
  if (f.maxBudget !== null && b.budget > f.maxBudget) return false;
  if (f.skills.length > 0 && !f.skills.every((s) => hasSkill(b, s))) return false;
  if (f.dueWithinDays !== null) {
    if (b.deadline === null) return false;
    if (b.deadline < now || b.deadline > now + f.dueWithinDays * 86_400_000) return false;
  }
  const q = f.q.trim().toLowerCase();
  if (q) {
    const haystack = [b.title, b.description, b.category ?? '', ...b.tags, ...b.skills]
      .join(' ')
      .toLowerCase();
    if (!q.split(/\s+/).every((term) => haystack.includes(term))) return false;
  }
  return true;
}

export function sortBounties(list: BoardBounty[], sort: BoardSort): BoardBounty[] {
  const out = [...list];
  const nullsLast = (v: number | null | undefined, dir: 1 | -1) =>
    v === null || v === undefined ? Number.POSITIVE_INFINITY : v * dir;
  switch (sort) {
    case 'budget-desc':
      return out.sort((a, b) => b.budget - a.budget);
    case 'budget-asc':
      return out.sort((a, b) => a.budget - b.budget);
    case 'deadline':
      return out.sort((a, b) => nullsLast(a.deadline, 1) - nullsLast(b.deadline, 1));
    case 'fewest-applicants':
      return out.sort((a, b) => nullsLast(a.applicants, 1) - nullsLast(b.applicants, 1));
    case 'newest':
    default:
      return out.sort((a, b) => nullsLast(a.postedAt, -1) - nullsLast(b.postedAt, -1));
  }
}

export function applyBoardFilters(list: BoardBounty[], f: BoardFilters, now = Date.now()): BoardBounty[] {
  return sortBounties(
    list.filter((b) => matchesFilters(b, f, now)),
    f.sort,
  );
}

/** Number of active (non-default) filters, for the "Filters (3)" badge. Sort is excluded. */
export function countActiveFilters(f: BoardFilters): number {
  return (
    (f.q.trim() ? 1 : 0) +
    f.difficulties.length +
    (f.category ? 1 : 0) +
    f.skills.length +
    (f.minBudget !== null ? 1 : 0) +
    (f.maxBudget !== null ? 1 : 0) +
    (f.dueWithinDays !== null ? 1 : 0)
  );
}

// ── URL round-trip ──────────────────────────────────────────────────────────

const MAX_Q = 200;
const MAX_LIST = 20;

function parseNonNegInt(v: string | null): number | null {
  if (v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

function parseList(v: string | null): string[] {
  if (!v) return [];
  return v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_LIST);
}

/** Read filters from a query string. Unknown or malformed values fall back to defaults. */
export function filtersFromParams(params: URLSearchParams): BoardFilters {
  const sort = params.get('sort');
  const due = parseNonNegInt(params.get('due'));
  return {
    q: (params.get('q') ?? '').slice(0, MAX_Q),
    difficulties: parseList(params.get('difficulty')).filter((d): d is Difficulty =>
      (DIFFICULTIES as readonly string[]).includes(d),
    ),
    category: params.get('category') || null,
    skills: parseList(params.get('skills')),
    minBudget: parseNonNegInt(params.get('min')),
    maxBudget: parseNonNegInt(params.get('max')),
    dueWithinDays: due && due > 0 ? Math.min(due, 365) : null,
    sort: (SORTS as readonly string[]).includes(sort ?? '') ? (sort as BoardSort) : 'newest',
  };
}

/** Serialise filters into a compact query string, omitting defaults. */
export function filtersToParams(f: BoardFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.difficulties.length) p.set('difficulty', f.difficulties.join(','));
  if (f.category) p.set('category', f.category);
  if (f.skills.length) p.set('skills', f.skills.join(','));
  if (f.minBudget !== null) p.set('min', String(f.minBudget));
  if (f.maxBudget !== null) p.set('max', String(f.maxBudget));
  if (f.dueWithinDays !== null) p.set('due', String(f.dueWithinDays));
  if (f.sort !== 'newest') p.set('sort', f.sort);
  return p;
}

/** Short human label for a filter set, used as a default saved-search name. */
export function describeFilters(f: BoardFilters): string {
  const parts: string[] = [];
  if (f.q.trim()) parts.push(`“${f.q.trim()}”`);
  if (f.category) parts.push(f.category);
  if (f.difficulties.length) parts.push(f.difficulties.join('/'));
  if (f.skills.length) parts.push(f.skills.join(', '));
  if (f.minBudget !== null || f.maxBudget !== null) {
    parts.push(`$${f.minBudget ?? 0}–${f.maxBudget !== null ? `$${f.maxBudget}` : '∞'}`);
  }
  if (f.dueWithinDays !== null) parts.push(`due ≤${f.dueWithinDays}d`);
  return parts.join(' · ') || 'All bounties';
}

// ── Saved searches (localStorage) ───────────────────────────────────────────

export const SAVED_SEARCHES_KEY = 'tamgora:bounties:saved-searches';
export const MAX_SAVED_SEARCHES = 10;

export interface SavedSearch {
  id: string;
  name: string;
  /** Serialised query string (see filtersToParams). */
  query: string;
  createdAt: number;
}

type ReadStore = Pick<Storage, 'getItem'> | undefined;
type RWStore = Pick<Storage, 'getItem' | 'setItem'> | undefined;

function isSavedSearch(x: unknown): x is SavedSearch {
  if (!x || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.name === 'string' &&
    typeof o.query === 'string' &&
    typeof o.createdAt === 'number'
  );
}

export function readSavedSearches(storage: ReadStore): SavedSearch[] {
  try {
    const raw = storage?.getItem(SAVED_SEARCHES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isSavedSearch).slice(0, MAX_SAVED_SEARCHES) : [];
  } catch {
    return [];
  }
}

function writeSavedSearches(storage: RWStore, list: SavedSearch[]): SavedSearch[] {
  try {
    storage?.setItem(SAVED_SEARCHES_KEY, JSON.stringify(list));
  } catch {
    // Storage full or disabled: the in-memory list still updates for this session.
  }
  return list;
}

/**
 * Save a filter set. Saving the same query again renames it instead of
 * duplicating; the newest entry goes first and the list is capped.
 */
export function saveSearch(
  storage: RWStore,
  name: string,
  filters: BoardFilters,
  now = Date.now(),
): SavedSearch[] {
  const query = filtersToParams(filters).toString();
  const cleanName = name.trim().slice(0, 60) || describeFilters(filters);
  const existing = readSavedSearches(storage).filter((s) => s.query !== query);
  const entry: SavedSearch = { id: `ss_${now.toString(36)}`, name: cleanName, query, createdAt: now };
  return writeSavedSearches(storage, [entry, ...existing].slice(0, MAX_SAVED_SEARCHES));
}

export function deleteSavedSearch(storage: RWStore, id: string): SavedSearch[] {
  return writeSavedSearches(
    storage,
    readSavedSearches(storage).filter((s) => s.id !== id),
  );
}

/** How many bounties in `list` a saved search currently matches. */
export function countMatches(list: BoardBounty[], saved: SavedSearch, now = Date.now()): number {
  const f = filtersFromParams(new URLSearchParams(saved.query));
  return list.filter((b) => matchesFilters(b, f, now)).length;
}

// ── Recommendations ─────────────────────────────────────────────────────────

export const MY_SKILLS_KEY = 'tamgora:bounties:my-skills';

export function readMySkills(storage: ReadStore): string[] {
  try {
    const raw = storage?.getItem(MY_SKILLS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 30)
      : [];
  } catch {
    return [];
  }
}

export function writeMySkills(storage: RWStore, skills: string[]): string[] {
  const unique = Array.from(new Set(skills.map((s) => s.trim()).filter(Boolean))).slice(0, 30);
  try {
    storage?.setItem(MY_SKILLS_KEY, JSON.stringify(unique));
  } catch {
    // ignore
  }
  return unique;
}

export interface Recommendation {
  bounty: BoardBounty;
  score: number;
  matched: string[];
  reasons: string[];
}

/**
 * Rank open bounties by how well they fit a set of skills.
 * Score = share of the bounty's skills/tags the user has (0..1, weighted x70)
 *       + freshness (up to 15) + low competition (up to 15).
 * Bounties with no skill overlap are never recommended.
 */
export function recommendBounties(
  list: BoardBounty[],
  mySkills: string[],
  limit = 3,
  now = Date.now(),
): Recommendation[] {
  if (mySkills.length === 0) return [];
  const mine = new Set(mySkills.map((s) => s.toLowerCase()));

  const recs: Recommendation[] = [];
  for (const b of list) {
    if (b.status !== 'open') continue;
    if (b.deadline !== null && b.deadline < now) continue;
    const wanted = Array.from(new Set([...b.skills, ...b.tags].map((s) => s.toLowerCase())));
    const matchedLower = wanted.filter((s) => mine.has(s));
    if (matchedLower.length === 0) continue;

    const coverage = wanted.length ? matchedLower.length / wanted.length : 0;
    const ageDays = b.postedAt !== null ? (now - b.postedAt) / 86_400_000 : 30;
    const freshness = Math.max(0, 15 - ageDays);
    const competition = b.applicants !== undefined ? Math.max(0, 15 - b.applicants) : 5;
    const score = Math.round(coverage * 70 + freshness + competition);

    const original = [...b.skills, ...b.tags];
    const matched = matchedLower.map((m) => original.find((o) => o.toLowerCase() === m) ?? m);
    const reasons = [`Matches ${matched.length} of your skills`];
    if (ageDays <= 3) reasons.push('Posted recently');
    if (b.applicants !== undefined && b.applicants <= 8) reasons.push('Few applicants so far');

    recs.push({ bounty: b, score, matched, reasons });
  }
  return recs.sort((a, b) => b.score - a.score || b.bounty.budget - a.bounty.budget).slice(0, limit);
}

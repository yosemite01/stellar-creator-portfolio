/**
 * Ranking for the global command palette (Cmd/Ctrl+K).
 *
 * Pure and synchronous so it can be unit tested and run on every keystroke
 * without a network round trip. Items come from the seed creators/bounties,
 * the static page list and the palette's own actions.
 */

export type PaletteGroup = 'Pages' | 'Creators' | 'Bounties' | 'Actions' | 'Recent';

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  title: string;
  /** Secondary line, e.g. a creator's title or a bounty's budget. */
  subtitle?: string;
  /** Extra words that should match but are not shown (skills, tags, aliases). */
  keywords?: string[];
  /** Route to navigate to. Actions without a href are handled by the caller. */
  href?: string;
}

export interface RankedItem extends PaletteItem {
  score: number;
}

/**
 * Score one candidate string against a lowercase query.
 * 0 means no match. Higher is better:
 *   100 exact, 80 prefix, 60 word-prefix, 40 substring, 1..20 in-order subsequence.
 */
export function scoreText(text: string, query: string): number {
  if (!query) return 0;
  const t = text.toLowerCase();
  if (t === query) return 100;
  if (t.startsWith(query)) return 80;
  if (t.split(/[\s\-_/.,:]+/).some((w) => w.startsWith(query))) return 60;
  if (t.includes(query)) return 40;

  // In-order subsequence ("bdes" -> "Brand DESign"). Reward tight matches.
  let ti = 0;
  let firstHit = -1;
  for (let qi = 0; qi < query.length; qi++) {
    const ch = query[qi];
    if (ch === ' ') continue;
    const found = t.indexOf(ch, ti);
    if (found === -1) return 0;
    if (firstHit === -1) firstHit = found;
    ti = found + 1;
  }
  const span = ti - firstHit;
  return Math.max(1, Math.round(20 * (query.replace(/\s/g, '').length / span)));
}

/** Best score of an item across its title, subtitle and keywords. Title wins ties. */
export function scoreItem(item: PaletteItem, rawQuery: string): number {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return 0;

  // Every whitespace-separated term must match somewhere ("alex design").
  const terms = query.split(/\s+/);
  const fields = [item.title, item.subtitle ?? '', ...(item.keywords ?? [])];
  let total = 0;
  for (const term of terms) {
    let best = 0;
    fields.forEach((field, i) => {
      if (!field) return;
      // Title matches count fully; secondary fields are discounted.
      const weight = i === 0 ? 1 : 0.7;
      best = Math.max(best, scoreText(field, term) * weight);
    });
    if (best === 0) return 0;
    total += best;
  }
  return Math.round(total / terms.length);
}

const GROUP_ORDER: PaletteGroup[] = ['Recent', 'Actions', 'Pages', 'Creators', 'Bounties'];

/**
 * Rank items for a query. With an empty query, returns `items` unchanged
 * (callers show defaults). Results are capped per group so one big group
 * can't push everything else off screen.
 */
export function rankPaletteItems(
  items: PaletteItem[],
  query: string,
  perGroupLimit = 6,
): RankedItem[] {
  if (!query.trim()) return items.map((i) => ({ ...i, score: 0 }));

  const ranked = items
    .map((item) => ({ ...item, score: scoreItem(item, query) }))
    .filter((i) => i.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));

  const counts = new Map<PaletteGroup, number>();
  return ranked.filter((i) => {
    const n = counts.get(i.group) ?? 0;
    if (n >= perGroupLimit) return false;
    counts.set(i.group, n + 1);
    return true;
  });
}

/** Bucket ranked items by group, keeping a stable group order. */
export function groupPaletteItems<T extends PaletteItem>(items: T[]): [PaletteGroup, T[]][] {
  const map = new Map<PaletteGroup, T[]>();
  for (const item of items) {
    const list = map.get(item.group) ?? [];
    list.push(item);
    map.set(item.group, list);
  }
  return GROUP_ORDER.filter((g) => map.has(g)).map((g) => [g, map.get(g)!]);
}

// ── Recent selections (localStorage) ────────────────────────────────────────

export const RECENT_KEY = 'tamgora:palette:recent';
const RECENT_MAX = 5;

/** Read recently chosen item ids. Never throws (private mode, bad JSON). */
export function readRecent(storage: Pick<Storage, 'getItem'> | undefined): string[] {
  try {
    const raw = storage?.getItem(RECENT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** Push an id to the front of the recent list (deduped, capped). */
export function pushRecent(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
  id: string,
): string[] {
  const next = [id, ...readRecent(storage).filter((x) => x !== id)].slice(0, RECENT_MAX);
  try {
    storage?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Quota or private mode: recents are a nicety, ignore.
  }
  return next;
}

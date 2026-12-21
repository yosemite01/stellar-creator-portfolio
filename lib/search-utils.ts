import { prisma } from '@/lib/prisma';

export interface SearchFilters {
  query?: string;
  discipline?: string;
  skills?: string[];
  minRate?: number;
  maxRate?: number;
  availability?: 'available' | 'limited' | 'unavailable';
  minRating?: number;
  limit?: number;
  offset?: number;
}

export interface BountyFilters {
  query?: string;
  difficulty?: string;
  category?: string;
  minBudget?: number;
  maxBudget?: number;
  status?: string;
  tags?: string[];
  limit?: number;
  offset?: number;
}

/**
 * Compute the Levenshtein edit distance between two strings.
 * Used for lightweight typo tolerance in search matching.
 */
export function levenshteinDistance(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (s.length === 0) return t.length;
  if (t.length === 0) return s.length;

  const prev = new Array<number>(t.length + 1);
  const curr = new Array<number>(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;

  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j];
  }

  return prev[t.length];
}

/**
 * Maximum edit distance allowed for a query term of the given length.
 * Short terms require exact matches; longer terms tolerate more typos.
 */
export function maxTypoDistance(term: string): number {
  if (term.length <= 3) return 0;
  if (term.length <= 6) return 1;
  return 2;
}

/**
 * Expand a query into typo-tolerant variants by matching each term against a
 * candidate vocabulary. Exact matches are always preserved and ranked first.
 */
export function expandQueryWithTypos(query: string, vocabulary: string[]): string[] {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  const variants = new Set<string>();

  for (const term of terms) {
    variants.add(term);
    const maxDist = maxTypoDistance(term);
    if (maxDist === 0) continue;

    for (const candidate of vocabulary) {
      if (candidate.toLowerCase() === term.toLowerCase()) continue;
      if (levenshteinDistance(term, candidate) <= maxDist) {
        variants.add(candidate);
      }
    }
  }

  return Array.from(variants);
}

/**
 * Score a candidate against a query for relevance ranking.
 * Exact matches rank highest, followed by prefix matches, then substring matches.
 */
export function relevanceScore(query: string, candidate: string): number {
  const q = query.trim().toLowerCase();
  const c = candidate.toLowerCase();
  if (!q) return 0;
  if (c === q) return 100;
  if (c.startsWith(q)) return 80;
  if (c.includes(q)) return 60;

  const terms = q.split(/\s+/).filter(Boolean);
  let score = 0;
  for (const term of terms) {
    if (c === term) score += 50;
    else if (c.startsWith(term)) score += 30;
    else if (c.includes(term)) score += 20;
    else if (levenshteinDistance(term, c) <= maxTypoDistance(term)) score += 10;
  }
  return score;
}

/**
 * Advanced search for creators with multiple filters (#1760: unified on Prisma).
 */
export async function searchCreators(filters: SearchFilters) {
  const limit = filters.limit || 10;
  const offset = filters.offset || 0;

  const where: Record<string, any> = {};

  if (filters.query) {
    where.OR = [
      { displayName: { contains: filters.query, mode: 'insensitive' } },
      { bio: { contains: filters.query, mode: 'insensitive' } },
    ];
  }

  if (filters.discipline) {
    where.discipline = { equals: filters.discipline, mode: 'insensitive' };
  }

  if (filters.skills && filters.skills.length > 0) {
    where.skills = { hasSome: filters.skills };
  }

  if (filters.minRating !== undefined) {
    where.rating = { gte: filters.minRating };
  }

  try {
    const [data, total] = await Promise.all([
      prisma.creatorProfile.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              email: true,
              name: true,
              image: true,
            },
          },
        },
        orderBy: [{ rating: 'desc' }, { completedProjects: 'desc' }],
        skip: offset,
        take: limit,
      }),
      prisma.creatorProfile.count({ where }),
    ]);

    const formatted = data.map((c: any) => ({
      ...c,
      title: c.displayName,
      users: c.user,
    }));

    return { data: formatted, error: null, count: total, limit, offset };
  } catch (error: any) {
    return { data: [], error, count: 0, limit, offset };
  }
}

/**
 * Advanced search for bounties with multiple filters (#1760: unified on Prisma).
 */
export async function searchBounties(filters: BountyFilters) {
  const limit = filters.limit || 10;
  const offset = filters.offset || 0;

  const where: Record<string, any> = {};

  if (filters.query) {
    where.OR = [
      { title: { contains: filters.query, mode: 'insensitive' } },
      { description: { contains: filters.query, mode: 'insensitive' } },
    ];
  }

  if (filters.difficulty) {
    where.difficulty = filters.difficulty.toLowerCase();
  }

  if (filters.category) {
    where.category = { equals: filters.category, mode: 'insensitive' };
  }

  if (filters.minBudget !== undefined || filters.maxBudget !== undefined) {
    where.budget = {};
    if (filters.minBudget !== undefined) where.budget.gte = filters.minBudget;
    if (filters.maxBudget !== undefined) where.budget.lte = filters.maxBudget;
  }

  if (filters.status) {
    where.status = filters.status.toUpperCase();
  }

  if (filters.tags && filters.tags.length > 0) {
    where.tags = { hasSome: filters.tags };
  }

  try {
    const [data, total] = await Promise.all([
      prisma.bounty.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: limit,
      }),
      prisma.bounty.count({ where }),
    ]);

    return { data, error: null, count: total, limit, offset };
  } catch (error: any) {
    return { data: [], error, count: 0, limit, offset };
  }
}

/**
 * Get search suggestions for autocomplete (#1760: unified on Prisma).
 */
export async function getCreatorSearchSuggestions(query: string) {
  if (query.length < 2) {
    return [];
  }

  try {
    const creators = await prisma.creatorProfile.findMany({
      where: {
        OR: [
          { displayName: { contains: query, mode: 'insensitive' } },
          { bio: { contains: query, mode: 'insensitive' } },
        ],
      },
      select: {
        id: true,
        displayName: true,
        bio: true,
        skills: true,
      },
      take: 5,
    });

    return creators.map((c) => ({
      id: c.id,
      title: c.displayName,
      bio: c.bio,
      skills: c.skills,
    }));
  } catch {
    return [];
  }
}

/**
 * Parse search operators (e.g., "discipline:design skill:figma")
 */
export function parseSearchOperators(query: string): SearchFilters {
  const filters: SearchFilters = {};
  const parts = query.split(' ');
  const textParts: string[] = [];

  for (const part of parts) {
    if (part.includes(':')) {
      const [key, value] = part.split(':');

      switch (key) {
        case 'discipline':
          filters.discipline = value;
          break;
        case 'skill':
          filters.skills = filters.skills || [];
          filters.skills.push(value);
          break;
        case 'minrate':
          filters.minRate = parseInt(value, 10);
          break;
        case 'maxrate':
          filters.maxRate = parseInt(value, 10);
          break;
        case 'rating':
          filters.minRating = parseFloat(value);
          break;
        case 'availability':
          filters.availability = value as 'available' | 'limited' | 'unavailable';
          break;
        default:
          textParts.push(part);
      }
    } else {
      textParts.push(part);
    }
  }

  filters.query = textParts.join(' ');
  return filters;
}

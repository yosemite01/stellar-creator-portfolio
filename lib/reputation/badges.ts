/**
 * Reputation badges and score for creator profiles.
 *
 * Badges come from two places:
 *  - awarded: admin-granted `verification.badges` (certified, etc.)
 *  - earned:  derived from public profile signals (rating, reviews, response
 *    time, experience, delivered projects, repeat clients, verification)
 * Each derivable badge also reports progress so the UI can show "2 more
 * reviews to Top Rated". Pure; no I/O.
 */
import type { Creator, SpecialBadge } from '@/lib/services/creators-data';

export type BadgeId =
  | 'verified'
  | 'top-rated'
  | 'responsive'
  | 'certified'
  | 'rising-star'
  | 'veteran'
  | 'prolific'
  | 'client-favorite';

export type BadgeTone = 'blue' | 'amber' | 'sky' | 'violet' | 'emerald' | 'slate' | 'rose' | 'indigo';

export interface ReputationBadge {
  id: BadgeId;
  label: string;
  description: string;
  tone: BadgeTone;
  earned: boolean;
  /** 0..1 progress toward earning; 1 when earned. */
  progress: number;
  /** What's left, e.g. "4 more reviews". Undefined once earned or when not derivable. */
  remaining?: string;
  /** 'awarded' = granted by an admin; 'earned' = derived from activity. */
  source: 'awarded' | 'earned';
}

export const TOP_RATED = { minRating: 4.8, minReviews: 10 };
export const RESPONSIVE_MAX_HOURS = 2;
export const VETERAN_YEARS = 8;
export const PROLIFIC_PROJECTS = 50;
export const CLIENT_FAVORITE_CLIENTS = 20;

/**
 * Parse "1 hour", "2 hours", "30 min", "1 day", "< 2h" into hours.
 * Returns null when it can't tell.
 */
export function parseResponseHours(text: string | undefined): number | null {
  if (!text) return null;
  const m = text.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?)\b/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2];
  if (unit.startsWith('m')) return n / 60;
  if (unit.startsWith('d')) return n * 24;
  return n;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const plural = (n: number, word: string) => `${n} more ${word}${n === 1 ? '' : 's'}`;

const DEFINITIONS: Record<BadgeId, { label: string; description: string; tone: BadgeTone }> = {
  verified: { label: 'Verified', description: 'Identity verified by the Tamgora team', tone: 'blue' },
  'top-rated': {
    label: 'Top Rated',
    description: `Rated ${TOP_RATED.minRating}+ across at least ${TOP_RATED.minReviews} client reviews`,
    tone: 'amber',
  },
  responsive: {
    label: 'Responsive',
    description: `Typically replies within ${RESPONSIVE_MAX_HOURS} hours`,
    tone: 'sky',
  },
  certified: { label: 'Certified', description: 'Passed a Tamgora skills certification', tone: 'violet' },
  'rising-star': { label: 'Rising Star', description: 'Fast-growing creator with exceptional momentum', tone: 'emerald' },
  veteran: { label: 'Veteran', description: `${VETERAN_YEARS}+ years of professional experience`, tone: 'slate' },
  prolific: { label: 'Prolific', description: `${PROLIFIC_PROJECTS}+ projects delivered`, tone: 'indigo' },
  'client-favorite': {
    label: 'Client Favorite',
    description: `Trusted by ${CLIENT_FAVORITE_CLIENTS}+ clients`,
    tone: 'rose',
  },
};

type ReputationInput = Pick<
  Creator,
  'verification' | 'rating' | 'reviewCount' | 'responseTime' | 'stats'
>;

function make(
  id: BadgeId,
  earned: boolean,
  progress: number,
  remaining: string | undefined,
  source: ReputationBadge['source'] = 'earned',
): ReputationBadge {
  return {
    id,
    ...DEFINITIONS[id],
    earned,
    progress: earned ? 1 : clamp01(progress),
    remaining: earned ? undefined : remaining,
    source,
  };
}

/** Every badge with earned state and progress, earned first (stable order otherwise). */
export function computeBadges(creator: ReputationInput): ReputationBadge[] {
  const awarded = new Set<SpecialBadge>(creator.verification?.badges ?? []);
  const rating = creator.rating ?? 0;
  const reviews = creator.reviewCount ?? 0;
  const hours = parseResponseHours(creator.responseTime);
  const years = creator.stats?.experience ?? 0;
  const projects = creator.stats?.projects ?? 0;
  const clients = creator.stats?.clients ?? 0;
  const status = creator.verification?.status ?? 'unverified';

  const badges: ReputationBadge[] = [];

  badges.push(
    make('verified', status === 'verified', status === 'pending' ? 0.5 : 0, status === 'pending' ? 'Review in progress' : 'Complete identity verification'),
  );

  // Top Rated: earned by the numbers, or awarded explicitly.
  const topByNumbers = rating >= TOP_RATED.minRating && reviews >= TOP_RATED.minReviews;
  const reviewGap = Math.max(0, TOP_RATED.minReviews - reviews);
  badges.push(
    make(
      'top-rated',
      topByNumbers || awarded.has('top-rated'),
      Math.min(reviews / TOP_RATED.minReviews, rating / TOP_RATED.minRating),
      reviewGap > 0 ? plural(reviewGap, 'review') : `Raise rating to ${TOP_RATED.minRating}`,
      topByNumbers ? 'earned' : awarded.has('top-rated') ? 'awarded' : 'earned',
    ),
  );

  const responsiveByNumbers = hours !== null && hours <= RESPONSIVE_MAX_HOURS;
  badges.push(
    make(
      'responsive',
      responsiveByNumbers || awarded.has('responsive'),
      hours === null ? 0 : RESPONSIVE_MAX_HOURS / hours,
      hours === null ? 'Set a typical response time' : `Reply within ${RESPONSIVE_MAX_HOURS}h`,
      responsiveByNumbers ? 'earned' : awarded.has('responsive') ? 'awarded' : 'earned',
    ),
  );

  badges.push(make('veteran', years >= VETERAN_YEARS, years / VETERAN_YEARS, plural(Math.max(0, VETERAN_YEARS - years), 'year')));
  badges.push(make('prolific', projects >= PROLIFIC_PROJECTS, projects / PROLIFIC_PROJECTS, plural(Math.max(0, PROLIFIC_PROJECTS - projects), 'project')));
  badges.push(
    make('client-favorite', clients >= CLIENT_FAVORITE_CLIENTS, clients / CLIENT_FAVORITE_CLIENTS, plural(Math.max(0, CLIENT_FAVORITE_CLIENTS - clients), 'client')),
  );

  // Admin-only badges: shown only when awarded, never as "locked".
  if (awarded.has('certified')) badges.push(make('certified', true, 1, undefined, 'awarded'));
  if (awarded.has('rising-star')) badges.push(make('rising-star', true, 1, undefined, 'awarded'));

  return badges
    .map((b, i) => ({ b, i }))
    .sort((x, y) => Number(y.b.earned) - Number(x.b.earned) || x.i - y.i)
    .map(({ b }) => b);
}

export const earnedBadges = (creator: ReputationInput) => computeBadges(creator).filter((b) => b.earned);

/** The locked badge closest to being earned, for a "next milestone" nudge. */
export function nextBadge(creator: ReputationInput): ReputationBadge | null {
  const locked = computeBadges(creator).filter((b) => !b.earned && b.progress > 0);
  return locked.sort((a, b) => b.progress - a.progress)[0] ?? null;
}

export type ReputationTier = 'New' | 'Bronze' | 'Silver' | 'Gold' | 'Platinum';

export interface ReputationScore {
  score: number;
  tier: ReputationTier;
  breakdown: { label: string; points: number; max: number }[];
}

/**
 * 0–100 reputation score. Rating quality is weighted by review volume so a
 * single 5-star review can't outrank a long track record.
 *   rating   40  (rating/5 × confidence, confidence = min(1, reviews/20))
 *   delivery 25  (projects, capped at 50)
 *   clients  15  (clients, capped at 20)
 *   tenure   10  (years, capped at 10)
 *   trust    10  (verified 10, pending 4)
 */
export function computeReputationScore(creator: ReputationInput): ReputationScore {
  const reviews = creator.reviewCount ?? 0;
  const confidence = Math.min(1, reviews / 20);
  const status = creator.verification?.status ?? 'unverified';
  const breakdown = [
    { label: 'Client ratings', points: Math.round(40 * ((creator.rating ?? 0) / 5) * confidence), max: 40 },
    { label: 'Projects delivered', points: Math.round(25 * Math.min(1, (creator.stats?.projects ?? 0) / 50)), max: 25 },
    { label: 'Repeat clients', points: Math.round(15 * Math.min(1, (creator.stats?.clients ?? 0) / 20)), max: 15 },
    { label: 'Experience', points: Math.round(10 * Math.min(1, (creator.stats?.experience ?? 0) / 10)), max: 10 },
    { label: 'Verification', points: status === 'verified' ? 10 : status === 'pending' ? 4 : 0, max: 10 },
  ];
  const score = breakdown.reduce((s, b) => s + b.points, 0);
  const tier: ReputationTier =
    score >= 85 ? 'Platinum' : score >= 70 ? 'Gold' : score >= 50 ? 'Silver' : score >= 25 ? 'Bronze' : 'New';
  return { score, tier, breakdown };
}

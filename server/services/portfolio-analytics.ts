/**
 * Portfolio analytics for creators: deduplicated profile views and the
 * application -> acceptance -> completion -> payout funnel, all from real
 * rows (ProfileView, BountyApplication, Bounty, Transaction).
 *
 * Privacy: a viewer is identified by a salted SHA-256 of their user id (or
 * IP + user agent when signed out) and the UTC day, so a viewer can be
 * deduplicated within a day but not followed across days, and no raw IP or
 * user agent is ever stored. Bots and the creator's own views are ignored.
 */
import crypto from 'crypto';
import type { PrismaClient } from '@/lib/generated/prisma/client';
import { HttpError } from '@/server/api/http';

type Db = PrismaClient;

const BOT_UA = /bot|crawler|spider|crawling|preview|facebookexternalhit|slurp|headless|lighthouse/i;
const DAY_MS = 86_400_000;

function salt() {
  return process.env.ANALYTICS_SALT || process.env.NEXTAUTH_SECRET || 'portfolio-analytics';
}

export function utcDay(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function viewerHash(identity: string, day: Date): string {
  return crypto
    .createHash('sha256')
    .update(`${salt()}|${day.toISOString().slice(0, 10)}|${identity}`)
    .digest('hex');
}

/** Hostname of a referrer URL, or null for missing/invalid/same-site ones. */
export function referrerHost(referrer: string | null | undefined, ownHost?: string | null): string | null {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '');
    if (!host || (ownHost && host === ownHost.toLowerCase().replace(/^www\./, ''))) return null;
    return host.slice(0, 255);
  } catch {
    return null;
  }
}

export interface ViewInput {
  creatorId: string;
  viewerUserId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  referrer?: string | null;
  ownHost?: string | null;
  now?: Date;
}

/** Record a view. Returns whether a new (deduplicated) view was counted. */
export async function recordProfileView(db: Db, input: ViewInput): Promise<{ counted: boolean; reason?: string }> {
  if (input.userAgent && BOT_UA.test(input.userAgent)) return { counted: false, reason: 'bot' };
  const profile = await db.creatorProfile.findFirst({
    where: { OR: [{ id: input.creatorId }, { userId: input.creatorId }] },
    select: { id: true, userId: true },
  });
  if (!profile) throw new HttpError(404, 'Creator not found');
  if (input.viewerUserId && input.viewerUserId === profile.userId) return { counted: false, reason: 'self' };

  const identity = input.viewerUserId
    ? `u:${input.viewerUserId}`
    : `a:${input.ip ?? 'unknown'}|${input.userAgent ?? ''}`;
  const day = utcDay(input.now);
  const res = await db.profileView.createMany({
    data: [
      {
        creatorProfileId: profile.id,
        viewerHash: viewerHash(identity, day),
        viewerUserId: input.viewerUserId ?? null,
        referrerHost: referrerHost(input.referrer, input.ownHost),
        day,
      },
    ],
    skipDuplicates: true,
  });
  return res.count === 1 ? { counted: true } : { counted: false, reason: 'duplicate' };
}

function pct(n: number, d: number) {
  return d > 0 ? Math.round((n / d) * 1000) / 10 : 0;
}

/** Analytics for the creator owning `userId` over the last `days` days. */
export async function getPortfolioAnalytics(db: Db, userId: string, days = 30, now = new Date()) {
  const profile = await db.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!profile) throw new HttpError(404, 'Create a creator profile to see analytics');

  const end = utcDay(now);
  const start = new Date(end.getTime() - (days - 1) * DAY_MS);
  const prevStart = new Date(start.getTime() - days * DAY_MS);
  const since = start;

  const [daily, prevViews, referrers, signedIn, apps, completed, earned] = await Promise.all([
    db.profileView.groupBy({
      by: ['day'],
      where: { creatorProfileId: profile.id, day: { gte: start, lte: end } },
      _count: { _all: true },
    }),
    db.profileView.count({ where: { creatorProfileId: profile.id, day: { gte: prevStart, lt: start } } }),
    db.profileView.groupBy({
      by: ['referrerHost'],
      where: { creatorProfileId: profile.id, day: { gte: start, lte: end }, referrerHost: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { referrerHost: 'desc' } },
      take: 5,
    }),
    db.profileView.findMany({
      where: { creatorProfileId: profile.id, day: { gte: start, lte: end }, viewerUserId: { not: null } },
      distinct: ['viewerUserId'],
      select: { viewerUserId: true },
    }),
    db.bountyApplication.groupBy({
      by: ['status'],
      where: { applicantId: userId, createdAt: { gte: since } },
      _count: { _all: true },
    }),
    db.bountyApplication.count({
      where: { applicantId: userId, status: 'ACCEPTED', bounty: { status: 'COMPLETED' }, updatedAt: { gte: since } },
    }),
    db.transaction.aggregate({
      where: {
        userId,
        status: 'completed',
        type: { in: ['escrow_release', 'escrow_milestone_release'] },
        createdAt: { gte: since },
      },
      _sum: { amount: true },
    }),
  ]);

  const byDay = new Map(daily.map((d) => [d.day.toISOString().slice(0, 10), d._count._all]));
  const series = Array.from({ length: days }, (_, i) => {
    const date = new Date(start.getTime() + i * DAY_MS).toISOString().slice(0, 10);
    return { date, views: byDay.get(date) ?? 0 };
  });
  const views = series.reduce((s, d) => s + d.views, 0);
  const count = (status: string) => apps.find((a) => a.status === status)?._count._all ?? 0;
  const applications = apps.reduce((s, a) => s + a._count._all, 0);
  const accepted = count('ACCEPTED');
  const topReferrers = referrers.map((r) => ({ host: r.referrerHost!, views: r._count._all }));

  return {
    range: { days, start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) },
    isEmpty: views === 0 && applications === 0 && completed === 0 && (earned._sum.amount ?? 0) === 0,
    views: {
      total: views,
      previousPeriod: prevViews,
      changePercent: prevViews > 0 ? Math.round(((views - prevViews) / prevViews) * 1000) / 10 : null,
      signedInViewers: signedIn.length,
      daily: series,
      topReferrers,
    },
    funnel: {
      applications,
      pending: count('PENDING'),
      accepted,
      rejected: count('REJECTED'),
      withdrawn: count('WITHDRAWN'),
      completed,
      acceptanceRate: pct(accepted, applications - count('WITHDRAWN') - count('PENDING')),
      earned: earned._sum.amount ?? 0,
    },
  };
}

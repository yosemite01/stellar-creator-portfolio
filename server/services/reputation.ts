/**
 * Creator reputation, derived only from things that actually happened on
 * the platform:
 *
 *  - quality:     approved reviews, as a Bayesian average so a single 5-star
 *                 review does not outrank fifty 4.8-star ones
 *  - volume:      completed bounties (accepted application, bounty COMPLETED),
 *                 log-scaled
 *  - reliability: disputes the creator lost, relative to their track record
 *
 * score = 100 * (0.5 * quality + 0.3 * volume + 0.2 * reliability)
 *
 * Snapshots are stored in CreatorReputation for the leaderboard, and the
 * creator's profile `rating` / `completedProjects` are kept in step so the
 * existing UI shows real numbers.
 */
import { revalidateTag, unstable_cache } from 'next/cache';
import type { PrismaClient } from '@/lib/generated/prisma/client';

export interface ReputationInputs {
  completedBounties: number;
  reviewCount: number;
  ratingSum: number;
  disputesTotal: number;
  disputesLost: number;
  totalEarned: number;
}

export type ReputationTier = 'new' | 'rising' | 'trusted' | 'top';

export interface ReputationScore {
  score: number;
  tier: ReputationTier;
  averageRating: number;
  components: { quality: number; volume: number; reliability: number };
}

/** Prior for the Bayesian rating: behaves like PRIOR_WEIGHT reviews of PRIOR_MEAN. */
export const PRIOR_MEAN = 3.5;
export const PRIOR_WEIGHT = 5;
/** Completed bounties at which the volume component saturates. */
export const VOLUME_SATURATION = 50;

/** Cache tag for leaderboard reads; revalidate with `revalidateTag(LEADERBOARD_CACHE_TAG)`. */
export const LEADERBOARD_CACHE_TAG = 'leaderboard';

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeReputationScore(i: ReputationInputs): ReputationScore {
  const reviews = Math.max(0, i.reviewCount);
  const completed = Math.max(0, i.completedBounties);
  const lost = Math.max(0, i.disputesLost);

  const bayes = (i.ratingSum + PRIOR_MEAN * PRIOR_WEIGHT) / (reviews + PRIOR_WEIGHT);
  const quality = Math.min(1, Math.max(0, (bayes - 1) / 4));
  const volume = Math.min(1, Math.log10(1 + completed) / Math.log10(1 + VOLUME_SATURATION));
  // Each lost dispute weighs as much as two completed bounties.
  const reliability = (completed + 1) / (completed + 1 + 2 * lost);

  const score = Math.round(100 * (0.5 * quality + 0.3 * volume + 0.2 * reliability));
  let tier: ReputationTier;
  if (completed === 0 && reviews === 0) tier = 'new';
  else if (score >= 80) tier = 'top';
  else if (score >= 60) tier = 'trusted';
  else tier = 'rising';

  return {
    score: Math.min(100, Math.max(0, score)),
    tier,
    averageRating: reviews > 0 ? Math.round((i.ratingSum / reviews) * 10) / 10 : 0,
    components: { quality: round2(quality), volume: round2(volume), reliability: round2(reliability) },
  };
}

type Db = PrismaClient;

/** Resolve a creator by CreatorProfile id or User id. */
export async function findCreator(db: Db, id: string) {
  return db.creatorProfile.findFirst({
    where: { OR: [{ id }, { userId: id }] },
    select: { id: true, userId: true, displayName: true, avatar: true, discipline: true },
  });
}

export async function gatherReputationInputs(
  db: Db,
  creator: { id: string; userId: string },
): Promise<ReputationInputs> {
  const [completedBounties, reviewAgg, disputes, earned] = await Promise.all([
    db.bountyApplication.count({
      where: { applicantId: creator.userId, status: 'ACCEPTED', bounty: { status: 'COMPLETED' } },
    }),
    db.review.aggregate({
      where: { creatorId: creator.id, status: 'APPROVED' },
      _count: { _all: true },
      _sum: { rating: true },
    }),
    db.dispute.findMany({
      where: { creatorId: creator.userId },
      select: { status: true, reason: true, milestoneId: true },
    }),
    db.transaction.aggregate({
      where: {
        userId: creator.userId,
        status: 'completed',
        type: { in: ['escrow_release', 'escrow_milestone_release'] },
      },
      _sum: { amount: true },
    }),
  ]);

  // Milestone disputes carry their outcome on the milestone itself.
  const milestoneIds = disputes.map((d) => d.milestoneId).filter((x): x is string => !!x);
  const refundedMilestones = milestoneIds.length
    ? new Set(
        (
          await db.escrowMilestone.findMany({
            where: { id: { in: milestoneIds }, status: 'refunded' },
            select: { id: true },
          })
        ).map((m) => m.id),
      )
    : new Set<string>();

  const disputesLost = disputes.filter(
    (d) =>
      d.status === 'resolved' &&
      (d.reason === 'refund_to_creator' || (d.milestoneId && refundedMilestones.has(d.milestoneId))),
  ).length;

  return {
    completedBounties,
    reviewCount: reviewAgg._count._all,
    ratingSum: reviewAgg._sum.rating ?? 0,
    disputesTotal: disputes.length,
    disputesLost,
    totalEarned: earned._sum.amount ?? 0,
  };
}

/** Recompute, persist and return a creator's reputation. */
export async function refreshCreatorReputation(db: Db, creator: { id: string; userId: string }) {
  const inputs = await gatherReputationInputs(db, creator);
  const result = computeReputationScore(inputs);
  const snapshot = {
    score: result.score,
    tier: result.tier,
    completedBounties: inputs.completedBounties,
    reviewCount: inputs.reviewCount,
    averageRating: result.averageRating,
    disputesTotal: inputs.disputesTotal,
    disputesLost: inputs.disputesLost,
    totalEarned: inputs.totalEarned,
    computedAt: new Date(),
  };
  await db.$transaction([
    db.creatorReputation.upsert({
      where: { userId: creator.userId },
      create: { userId: creator.userId, ...snapshot },
      update: snapshot,
    }),
    db.creatorProfile.update({
      where: { id: creator.id },
      data: { rating: result.averageRating, completedProjects: inputs.completedBounties },
    }),
  ]);
  return { ...snapshot, components: result.components };
}

/** Drop cached leaderboard reads (call after reputation snapshots change). */
export function revalidateLeaderboardCache(): void {
  try {
    revalidateTag(LEADERBOARD_CACHE_TAG, 'max');
  } catch {
    // Outside a Next.js request (scripts, tests) there is no cache to drop.
  }
}

/** Rebuild every creator's snapshot, in batches. Returns how many were refreshed. */
export async function refreshAllReputations(db: Db, batchSize = 100) {
  let cursor: string | undefined;
  let refreshed = 0;
  for (;;) {
    const batch = await db.creatorProfile.findMany({
      select: { id: true, userId: true },
      orderBy: { id: 'asc' },
      take: batchSize,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (batch.length === 0) break;
    for (const creator of batch) {
      await refreshCreatorReputation(db, creator);
      refreshed += 1;
    }
    cursor = batch[batch.length - 1].id;
  }
  return refreshed;
}

/**
 * Highest-scoring creators from the stored snapshots.
 *
 * Anti-gaming: suspended and flagged accounts are excluded. Ties are broken
 * deterministically by completed bounties, then review count, then userId so
 * the ordering is stable across requests and cache entries.
 *
 * Results are cached under LEADERBOARD_CACHE_TAG; call
 * `revalidateTag(LEADERBOARD_CACHE_TAG)` after reputation refreshes.
 */
export async function getLeaderboard(
  db: Db,
  opts: { limit?: number; discipline?: string | null } = {},
) {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const discipline = opts.discipline ?? null;

  const load = unstable_cache(
    async () => {
      const rows = await db.creatorReputation.findMany({
        where: {
          tier: { not: 'new' },
          // Anti-gaming: suspended and moderation-flagged accounts are
          // excluded. To-one relation filters need `is`.
          user: {
            is: {
              suspendedAt: null,
              flaggedAt: null,
              creatorProfile: discipline ? { is: { discipline } } : { isNot: null },
            },
          },
        },
        orderBy: [
          { score: 'desc' },
          { completedBounties: 'desc' },
          { reviewCount: 'desc' },
          { userId: 'asc' },
        ],
        take: limit,
        include: {
          user: {
            select: {
              creatorProfile: {
                select: { id: true, displayName: true, avatar: true, discipline: true, verificationTier: true },
              },
            },
          },
        },
      });
      return rows.map((r, i) => ({
        rank: i + 1,
        creatorId: r.user.creatorProfile?.id ?? null,
        userId: r.userId,
        displayName: r.user.creatorProfile?.displayName ?? null,
        avatar: r.user.creatorProfile?.avatar ?? null,
        discipline: r.user.creatorProfile?.discipline ?? null,
        verificationTier: r.user.creatorProfile?.verificationTier ?? null,
        score: r.score,
        tier: r.tier,
        completedBounties: r.completedBounties,
        reviewCount: r.reviewCount,
        averageRating: r.averageRating,
      }));
    },
    ['leaderboard', String(limit), discipline ?? 'all'],
    { tags: [LEADERBOARD_CACHE_TAG], revalidate: 300 },
  );

  return load();
}

import { prisma } from '@/lib/prisma'
import {
  computePlatformAverages,
  type ApplicationRecord,
  type BountyRecord,
  type PlatformAverages,
  type ReviewRecord,
} from '@/lib/analytics/analytics-engine'

/**
 * Platform-wide peer benchmark for /api/analytics (#1916).
 *
 * Averages are recomputed from the database at most once per
 * `PLATFORM_AVERAGES_TTL_MS` (daily) and cached in-process; concurrent
 * callers share one in-flight computation. If a refresh fails the last good
 * snapshot keeps being served; with no snapshot at all the comparison is
 * hidden (`null`) rather than replaced with invented numbers.
 */
export const PLATFORM_AVERAGES_TTL_MS = 24 * 60 * 60 * 1000

const BOUNTY_STATUS: Record<string, BountyRecord['status']> = {
  OPEN: 'open',
  IN_PROGRESS: 'in-progress',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
}

const APPLICATION_STATUS: Record<string, ApplicationRecord['status']> = {
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  REJECTED: 'rejected',
  WITHDRAWN: 'withdrawn',
}

export interface PlatformDataSource {
  loadBounties(): Promise<BountyRecord[]>
  loadApplications(): Promise<ApplicationRecord[]>
  loadReviews(): Promise<ReviewRecord[]>
}

export const prismaPlatformDataSource: PlatformDataSource = {
  async loadBounties() {
    const rows = await prisma.bounty.findMany({
      select: {
        id: true,
        title: true,
        budget: true,
        status: true,
        category: true,
        creatorId: true,
        createdAt: true,
        updatedAt: true,
      },
    })
    return rows.map((b) => ({
      id: b.id,
      title: b.title,
      budget: b.budget,
      status: BOUNTY_STATUS[b.status] ?? 'open',
      category: b.category,
      creatorId: b.creatorId,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    }))
  },
  async loadApplications() {
    const rows = await prisma.bountyApplication.findMany({
      select: {
        id: true,
        bountyId: true,
        applicantId: true,
        proposedBudget: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    })
    return rows.map((a) => ({
      id: a.id,
      bountyId: a.bountyId,
      applicantId: a.applicantId,
      proposedBudget: a.proposedBudget,
      status: APPLICATION_STATUS[a.status] ?? 'pending',
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    }))
  },
  async loadReviews() {
    return prisma.review.findMany({
      where: { status: 'APPROVED' },
      select: { creatorId: true, rating: true },
    })
  },
}

interface CacheEntry {
  value: PlatformAverages | null
  expiresAt: number
}

let cache: CacheEntry | null = null
let inFlight: Promise<PlatformAverages | null> | null = null

/** Test hook: drop the cached snapshot. */
export function resetPlatformAveragesCache(): void {
  cache = null
  inFlight = null
}

export async function getPlatformAverages(
  source: PlatformDataSource = prismaPlatformDataSource,
  now: () => number = Date.now,
): Promise<PlatformAverages | null> {
  if (cache && cache.expiresAt > now()) return cache.value
  if (inFlight) return inFlight

  inFlight = (async () => {
    try {
      const [bounties, applications, reviews] = await Promise.all([
        source.loadBounties(),
        source.loadApplications(),
        source.loadReviews(),
      ])
      const value = computePlatformAverages(bounties, applications, reviews, undefined, new Date(now()))
      cache = { value, expiresAt: now() + PLATFORM_AVERAGES_TTL_MS }
      return value
    } catch (err) {
      console.error('[analytics] failed to compute platform averages', err)
      // Serve the stale snapshot if there is one; otherwise hide the benchmark.
      return cache?.value ?? null
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}

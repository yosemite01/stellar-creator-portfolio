import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import {
  computePlatformAverages,
  MIN_PEER_SAMPLE,
  type ApplicationRecord,
  type BountyRecord,
} from '@/lib/analytics/analytics-engine'
import {
  getPlatformAverages,
  resetPlatformAveragesCache,
  PLATFORM_AVERAGES_TTL_MS,
  type PlatformDataSource,
} from '@/server/services/platform-averages'

const T = '2026-01-01T00:00:00.000Z'

function bounty(id: string, creatorId: string, status: BountyRecord['status'], budget = 1000): BountyRecord {
  return { id, title: id, budget, status, category: null, createdAt: T, updatedAt: T, creatorId }
}

function app(id: string, applicantId: string, status: ApplicationRecord['status']): ApplicationRecord {
  return { id, bountyId: 'b', applicantId, proposedBudget: 0, status, createdAt: T, updatedAt: T }
}

// Fixture: 5 creators.
//  c1: 2 bounties, 1 completed (1000)  → completion 50, active 1
//  c2: 1 completed (3000)              → completion 100, active 0
//  c3: 1 open                          → completion 0, active 1
//  c4: 1 in-progress                   → completion 0, active 1
//  c5: 1 completed (2000), 1 cancelled → completion 50, active 0
const BOUNTIES: BountyRecord[] = [
  bounty('b1', 'c1', 'completed', 1000),
  bounty('b2', 'c1', 'open'),
  bounty('b3', 'c2', 'completed', 3000),
  bounty('b4', 'c3', 'open'),
  bounty('b5', 'c4', 'in-progress'),
  bounty('b6', 'c5', 'completed', 2000),
  bounty('b7', 'c5', 'cancelled'),
]
// a1: 1/2 accepted → 50; a2: 1/1 → 100; a3: 0/1 → 0  ⇒ mean 50
const APPS: ApplicationRecord[] = [
  app('x1', 'a1', 'accepted'),
  app('x2', 'a1', 'rejected'),
  app('x3', 'a2', 'accepted'),
  app('x4', 'a3', 'pending'),
]
const REVIEWS = [
  { creatorId: 'c1', rating: 5 },
  { creatorId: 'c1', rating: 3 }, // c1 mean 4
  { creatorId: 'c2', rating: 5 },
  { creatorId: 'c3', rating: 4 },
  { creatorId: 'c4', rating: 3 },
  { creatorId: 'c5', rating: 4 },
] // per-creator means 4,5,4,3,4 → 4

describe('computePlatformAverages', () => {
  it('averages fixture data per creator', () => {
    const out = computePlatformAverages(BOUNTIES, APPS, REVIEWS, MIN_PEER_SAMPLE, new Date(T))
    expect(out).toEqual({
      metrics: {
        'Completion Rate': 40, // (50+100+0+0+50)/5
        'Acceptance Rate': 50,
        'Avg Earnings': 2000, // (1000+3000+2000)/3
        'Active Bounties': 0.6, // (1+0+1+1+0)/5
        Rating: 4,
      },
      sampleSize: 5,
      computedAt: T,
    })
  })

  it('returns null when too few creators exist', () => {
    const few = BOUNTIES.filter((b) => b.creatorId !== 'c5')
    expect(computePlatformAverages(few, APPS, REVIEWS)).toBeNull()
  })

  it('omits the rating benchmark when too few creators are rated', () => {
    const out = computePlatformAverages(BOUNTIES, APPS, REVIEWS.slice(0, 3))
    expect(out?.metrics).not.toHaveProperty('Rating')
  })
})

describe('getPlatformAverages', () => {
  beforeEach(() => resetPlatformAveragesCache())

  function source(overrides: Partial<PlatformDataSource> = {}): PlatformDataSource {
    return {
      loadBounties: vi.fn().mockResolvedValue(BOUNTIES),
      loadApplications: vi.fn().mockResolvedValue(APPS),
      loadReviews: vi.fn().mockResolvedValue(REVIEWS),
      ...overrides,
    }
  }

  it('caches the result for a day', async () => {
    const src = source()
    let now = 0
    await getPlatformAverages(src, () => now)
    now = PLATFORM_AVERAGES_TTL_MS - 1
    await getPlatformAverages(src, () => now)
    expect(src.loadBounties).toHaveBeenCalledTimes(1)
    now = PLATFORM_AVERAGES_TTL_MS + 1
    await getPlatformAverages(src, () => now)
    expect(src.loadBounties).toHaveBeenCalledTimes(2)
  })

  it('shares one in-flight computation between concurrent callers', async () => {
    const src = source()
    await Promise.all([getPlatformAverages(src), getPlatformAverages(src)])
    expect(src.loadBounties).toHaveBeenCalledTimes(1)
  })

  it('hides the comparison when the database fails and nothing is cached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const src = source({ loadBounties: vi.fn().mockRejectedValue(new Error('db down')) })
    expect(await getPlatformAverages(src)).toBeNull()
  })

  it('serves the stale snapshot when a refresh fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let now = 0
    const first = await getPlatformAverages(source(), () => now)
    now = PLATFORM_AVERAGES_TTL_MS + 1
    const failing = source({ loadReviews: vi.fn().mockRejectedValue(new Error('timeout')) })
    expect(await getPlatformAverages(failing, () => now)).toEqual(first)
  })
})

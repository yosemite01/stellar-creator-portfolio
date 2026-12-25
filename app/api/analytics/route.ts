// @route-auth: session
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth/config'
import { prisma } from '@/lib/prisma'
import { getPlatformAverages } from '@/server/services/platform-averages'
import {
  computeEarningsMetrics,
  computePerformanceMetrics,
  computeConversionFunnel,
  computeTrendData,
  computePeerComparison,
  computePredictiveTrends,
  formatDataForExport,
  dateRangeFromPreset,
  type BountyRecord,
  type ApplicationRecord,
  type DatePreset,
  type DateRange,
  type Granularity,
} from '@/lib/analytics/analytics-engine'

const VALID_PRESETS = new Set(['7d', '30d', '90d', '1y', 'all'])

/**
 * GET /api/analytics
 *
 * Query params:
 * preset – 7d | 30d | 90d | 1y | all (default: 30d)
 * startDate / endDate – ISO-8601 (overrides preset)
 * granularity – daily | weekly | monthly (default: auto)
 * format – json | csv (default: json)
 */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl

  // --- Authentication: extract userId from session -------------------------
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  // --- Date range -----------------------------------------------------------
  let range: DateRange
  const startParam = searchParams.get('startDate')
  const endParam = searchParams.get('endDate')
  const preset = (searchParams.get('preset') || '30d') as DatePreset

  if (startParam && endParam) {
    const start = new Date(startParam)
    const end = new Date(endParam)
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
      return NextResponse.json(
        { error: 'Invalid date range. startDate must be before endDate.' },
        { status: 400 },
      )
    }
    range = { start, end }
  } else if (VALID_PRESETS.has(preset)) {
    range = dateRangeFromPreset(preset)
  } else {
    return NextResponse.json(
      { error: `Invalid preset. Must be one of: ${[...VALID_PRESETS].join(', ')}` },
      { status: 400 },
    )
  }

  // --- Granularity ----------------------------------------------------------
  const durationDays = Math.ceil(
    (range.end.getTime() - range.start.getTime()) / (1000 * 60 * 60 * 24),
  )
  const granularityParam = searchParams.get('granularity') as Granularity | null
  const granularity: Granularity =
    granularityParam && ['daily', 'weekly', 'monthly'].includes(granularityParam)
      ? granularityParam
      : durationDays <= 31
        ? 'daily'
        : durationDays <= 180
          ? 'weekly'
          : 'monthly'

  // --- Data: the caller's bounties and the applications they received ------
  const { bounties, applications } = await loadCreatorActivity(userId)

  // --- Compute metrics ------------------------------------------------------
  const earnings = computeEarningsMetrics(bounties, applications, range)
  const performance = computePerformanceMetrics(bounties, applications)
  const funnel = computeConversionFunnel(bounties, applications)

  const trendItems = bounties
    .filter((b) => b.status === 'completed')
    .map((b) => ({ date: b.updatedAt, value: b.budget }))
  const trend = computeTrendData(trendItems, range, granularity)
  const prediction = computePredictiveTrends(trend)

  const userMetrics: Record<string, number> = {
    'Completion Rate': performance.completionRate,
    'Acceptance Rate': performance.acceptanceRate,
    'Avg Earnings': earnings.averagePerBounty,
    'Active Bounties': performance.activeBounties,
    Rating: performance.avgRating,
  }
  // Real platform benchmark (#1916); omitted (empty) when the sample is too
  // small or the averages cannot be loaded.
  const platform = await getPlatformAverages()
  const peerComparison = platform ? computePeerComparison(userMetrics, platform.metrics) : []
  const peerSampleSize = platform?.sampleSize ?? 0

  const payload = {
    range: { start: range.start.toISOString(), end: range.end.toISOString() },
    granularity,
    earnings,
    performance,
    funnel,
    trend,
    prediction,
    peerComparison,
    peerSampleSize,
  }

  // --- Export format ---------------------------------------------------------
  const format = searchParams.get('format')
  if (format === 'csv') {
    const exported = formatDataForExport(payload as unknown as Record<string, unknown>, 'csv')
    return new NextResponse(exported.data, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="${exported.filename}"`,
      },
    })
  }

  return NextResponse.json(payload)
}

async function loadCreatorActivity(
  userId: string,
): Promise<{ bounties: BountyRecord[]; applications: ApplicationRecord[] }> {
  const rows = await prisma.bounty.findMany({
    where: { creatorId: userId },
    select: {
      id: true,
      title: true,
      budget: true,
      status: true,
      category: true,
      createdAt: true,
      updatedAt: true,
      creatorId: true,
      applications: {
        select: {
          id: true,
          bountyId: true,
          applicantId: true,
          proposedBudget: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  })

  const bounties: BountyRecord[] = rows.map((b) => ({
    id: b.id,
    title: b.title,
    budget: b.budget,
    status: b.status.toLowerCase().replace('_', '-') as BountyRecord['status'],
    category: b.category,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
    creatorId: b.creatorId,
  }))
  const applications: ApplicationRecord[] = rows.flatMap((b) =>
    b.applications.map((a) => ({
      id: a.id,
      bountyId: a.bountyId,
      applicantId: a.applicantId,
      proposedBudget: a.proposedBudget,
      status: a.status.toLowerCase() as ApplicationRecord['status'],
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    })),
  )
  return { bounties, applications }
}

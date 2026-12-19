import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Analytics API integration tests.
 *
 * We import the route handler directly and invoke it with a crafted
 * NextRequest — no running server required. The route is session-gated, so
 * next-auth is mocked to supply (or withhold) a signed-in user.
 */

const { getServerSession } = vi.hoisted(() => ({ getServerSession: vi.fn() }))

vi.mock('next-auth', () => ({ getServerSession }))
vi.mock('@/lib/auth/config', () => ({ authOptions: {} }))
// Platform benchmark comes from the database (#1916); stub it here.
vi.mock('@/server/services/platform-averages', () => ({
  getPlatformAverages: vi.fn().mockResolvedValue({
    metrics: {
      'Completion Rate': 60,
      'Acceptance Rate': 40,
      'Avg Earnings': 25000,
      'Active Bounties': 2,
      Rating: 4.1,
    },
    sampleSize: 12,
    computedAt: '2026-01-01T00:00:00.000Z',
  }),
}))

import { GET } from '@/app/api/analytics/route'
import { POST as postVitals } from '@/app/api/analytics/vitals/route'
import { NextRequest } from 'next/server'

beforeEach(() => {
  getServerSession.mockResolvedValue({ user: { id: 'user-1' } })
})

function makeRequest(params: Record<string, string> = {}) {
  const url = new URL('http://localhost:3000/api/analytics')
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v)
  }
  return new NextRequest(url)
}

function makeVitalsRequest(body: unknown) {
  return new NextRequest('http://localhost:3000/api/analytics/vitals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('GET /api/analytics', () => {
  it('returns 401 without a session', async () => {
    getServerSession.mockResolvedValue(null)
    const res = await GET(makeRequest({ preset: '30d' }))
    expect(res.status).toBe(401)
  })

  it('returns 200 with valid preset', async () => {
    const res = await GET(makeRequest({ preset: '30d' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.earnings).toBeDefined()
    expect(body.performance).toBeDefined()
    expect(body.funnel).toBeDefined()
    expect(body.trend).toBeDefined()
    expect(body.prediction).toBeDefined()
    expect(body.peerComparison).toBeDefined()
  })

  it('defaults to 30d if no preset given', async () => {
    const res = await GET(makeRequest())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.range).toBeDefined()
  })

  it('accepts custom date range', async () => {
    const res = await GET(makeRequest({
      startDate: '2025-01-01',
      endDate: '2025-06-01',
    }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(new Date(body.range.start).getFullYear()).toBe(2025)
  })

  it('returns 400 for invalid date range (start > end)', async () => {
    const res = await GET(makeRequest({
      startDate: '2025-06-30',
      endDate: '2025-06-01',
    }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Invalid date range/)
  })

  it('returns 400 for invalid preset', async () => {
    const res = await GET(makeRequest({ preset: 'invalid' }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Invalid preset/)
  })

  it('returns CSV when format=csv', async () => {
    const res = await GET(makeRequest({ preset: '30d', format: 'csv' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/csv')
    expect(res.headers.get('Content-Disposition')).toMatch(/attachment/)
    const text = await res.text()
    expect(text).toContain('Metric')
  })

  it('returns correct granularity for short range', async () => {
    const res = await GET(makeRequest({ preset: '7d' }))
    const body = await res.json()
    expect(body.granularity).toBe('daily')
  })

  it('returns correct granularity for long range', async () => {
    const res = await GET(makeRequest({ preset: '1y' }))
    const body = await res.json()
    expect(['weekly', 'monthly']).toContain(body.granularity)
  })

  it('accepts explicit granularity param', async () => {
    const res = await GET(makeRequest({ preset: '30d', granularity: 'monthly' }))
    const body = await res.json()
    expect(body.granularity).toBe('monthly')
  })

  it('earnings metrics have expected shape', async () => {
    const res = await GET(makeRequest({ preset: '1y' }))
    const body = await res.json()
    expect(typeof body.earnings.totalEarnings).toBe('number')
    expect(typeof body.earnings.averagePerBounty).toBe('number')
    expect(typeof body.earnings.completedCount).toBe('number')
    expect(typeof body.earnings.trend).toBe('number')
    expect(typeof body.earnings.byCategory).toBe('object')
  })

  it('funnel has four stages', async () => {
    const res = await GET(makeRequest({ preset: '30d' }))
    const body = await res.json()
    expect(body.funnel).toHaveLength(4)
    expect(body.funnel[0].name).toBe('Bounties Posted')
  })

  it('peer comparison returns array of metrics', async () => {
    const res = await GET(makeRequest({ preset: '30d' }))
    const body = await res.json()
    expect(Array.isArray(body.peerComparison)).toBe(true)
    expect(body.peerComparison.length).toBeGreaterThan(0)
    expect(body.peerComparison[0]).toHaveProperty('metric')
    expect(body.peerComparison[0]).toHaveProperty('you')
    expect(body.peerComparison[0]).toHaveProperty('average')
  })

  it('leaderboard response exposes only bucketed earnings labels', async () => {
    const res = await GET(makeRequest({ preset: '30d', view: 'leaderboard' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Array.isArray(body.leaderboard)).toBe(true)
    const allowed = ['<1k', '1k–5k', '5k–10k', '10k+']
    for (const entry of body.leaderboard) {
      expect(allowed).toContain(entry.earningsBucket)
      expect(entry).not.toHaveProperty('earnings')
      expect(entry).not.toHaveProperty('totalEarnings')
      expect(entry).not.toHaveProperty('earned')
    }
  })

  it('leaderboard JSON contains no numeric earnings values', async () => {
    const res = await GET(makeRequest({ preset: '30d', view: 'leaderboard' }))
    const body = await res.json()
    const serialized = JSON.stringify(body.leaderboard ?? [])
    expect(serialized).not.toMatch(/"(earnings|totalEarnings|earned)"\s*:\s*\d/)
  })

  it('returns zeroed analytics for a new creator with no activity', async () => {
    const res = await GET(makeRequest({ preset: '30d' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.earnings.totalEarnings).toBe(0)
    expect(body.earnings.completedCount).toBe(0)
    expect(Array.isArray(body.trend)).toBe(true)
    expect(body.trend.length).toBeGreaterThan(0)
    expect(body.funnel).toHaveLength(4)
    expect(body.funnel.every((stage: { count: number }) => stage.count === 0)).toBe(true)
  })

  it('handles empty custom range without throwing', async () => {
    const res = await GET(makeRequest({
      startDate: '2025-01-01',
      endDate: '2025-01-01',
    }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.range).toBeDefined()
    expect(Array.isArray(body.trend)).toBe(true)
  })

  it('rejects malformed date strings', async () => {
    const res = await GET(makeRequest({
      startDate: 'not-a-date',
      endDate: '2025-06-01',
    }))
    expect(res.status).toBe(400)
  })
})

describe('POST /api/analytics/vitals', () => {
  it('rejects an invalid payload with 400', async () => {
    const res = await postVitals(makeVitalsRequest({ name: 'NOT_A_METRIC', value: 'oops' }))
    expect(res.status).toBe(400)
  })

  it('rejects a payload with a missing value', async () => {
    const res = await postVitals(makeVitalsRequest({ name: 'LCP' }))
    expect(res.status).toBe(400)
  })

  it('accepts a valid payload', async () => {
    const res = await postVitals(makeVitalsRequest({ name: 'LCP', value: 1234.5, rating: 'good' }))
    expect([200, 204]).toContain(res.status)
  })

  it('drops outlier metric values', async () => {
    const res = await postVitals(makeVitalsRequest({ name: 'CLS', value: 999999 }))
    expect([200, 204]).toContain(res.status)
  })
})

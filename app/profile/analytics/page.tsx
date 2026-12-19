'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { Header } from '@/components/layout/header'
import { Footer } from '@/components/layout/footer'
import { SocialShare } from '@/components/common/social-share'
import { Button } from '@/components/ui/button'

// Dynamic import keeps Yjs/Worker APIs out of the SSR bundle
const AnalyticsDashboardReal = dynamic(
  () => import('@/components/analytics/analytics-dashboard').then((m) => m.AnalyticsDashboard),
  { ssr: false, loading: () => <AnalyticsSkeleton /> },
)

function AnalyticsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading analytics">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-md bg-muted" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-md bg-muted" />
      <div className="h-64 animate-pulse rounded-md bg-muted" />
    </div>
  )
}

function AnalyticsEmptyState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed py-16 text-center">
      <h2 className="text-xl font-semibold">No analytics yet</h2>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        Once you connect a data source and start earning, your real-time earnings, performance, and
        insights will appear here.
      </p>
      <Button className="mt-6" variant="outline" onClick={onRetry}>
        Refresh
      </Button>
    </div>
  )
}

interface AnalyticsSummary {
  hasData: boolean
}

export default function ProfileAnalyticsPage() {
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setStatus('loading')

    fetch('/api/analytics/summary', { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load analytics')
        return res.json() as Promise<AnalyticsSummary>
      })
      .then((data) => {
        if (cancelled) return
        setStatus(data?.hasData ? 'ready' : 'empty')
      })
      .catch(() => {
        if (cancelled) return
        setStatus('error')
      })

    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const retry = () => setReloadKey((k) => k + 1)

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />
      <main id="main-content" tabIndex={-1} className="flex-grow container max-w-5xl mx-auto px-4 py-10">
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Analytics</h1>
            <p className="text-muted-foreground mt-1">
              Real-time earnings, performance, and insights from connected data sources.
            </p>
          </div>
          <SocialShare
            title="Check out my earnings on Tamgora Creators!"
            description="Creator analytics and milestones"
            url="/profile/analytics"
            hashtags={['TamgoraCreators', 'Web3Earnings', 'Milestone']}
          />
        </div>
        {status === 'loading' && <AnalyticsSkeleton />}
        {status === 'empty' && <AnalyticsEmptyState onRetry={retry} />}
        {status === 'error' && (
          <div className="flex flex-col items-center justify-center rounded-md border border-dashed py-16 text-center">
            <h2 className="text-xl font-semibold">Couldn&apos;t load analytics</h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              Something went wrong while fetching your analytics. Please try again.
            </p>
            <Button className="mt-6" variant="outline" onClick={retry}>
              Try again
            </Button>
          </div>
        )}
        {status === 'ready' && <AnalyticsDashboardReal />}
      </main>
      <Footer />
    </div>
  )
}

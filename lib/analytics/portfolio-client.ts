/**
 * Portfolio analytics (see NOTES):
 *   POST /api/creators/:id/views         { referrer? }  → 202 (deduped server-side)
 *   GET  /api/creators/me/analytics?days → views + application funnel
 */

export interface PortfolioAnalytics {
  range: { days: number; start: string; end: string };
  views: {
    total: number;
    previousPeriod: number;
    changePercent: number | null;
    signedInViewers: number;
    daily: { date: string; views: number }[];
    topReferrers: { host: string; views: number }[];
  };
  funnel: {
    applications: number;
    pending: number;
    accepted: number;
    rejected: number;
    withdrawn: number;
    completed: number;
    acceptanceRate: number | null;
    earned: number;
  };
}

export const ANALYTICS_RANGES = [7, 30, 90, 365] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

export type AnalyticsResult =
  | { kind: 'ok'; data: PortfolioAnalytics }
  | { kind: 'signed-out' }
  | { kind: 'no-profile' }
  | { kind: 'error'; message: string };

type Fetch = typeof fetch;

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Fill missing days with zero so charts show gaps honestly instead of skipping them. */
export function fillDaily(daily: { date: string; views: number }[], start: string, end: string): { date: string; views: number }[] {
  const byDate = new Map(daily.map((d) => [d.date, d.views]));
  const out: { date: string; views: number }[] = [];
  const s = new Date(`${start.slice(0, 10)}T00:00:00Z`);
  const e = new Date(`${end.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return daily;
  for (let t = s.getTime(), i = 0; t <= e.getTime() && i < 400; t += 86_400_000, i++) {
    const key = new Date(t).toISOString().slice(0, 10);
    out.push({ date: key, views: byDate.get(key) ?? 0 });
  }
  return out;
}

export function parseAnalytics(body: unknown): PortfolioAnalytics | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, any>;
  if (!b.views || !b.funnel || !b.range) return null;
  const daily = Array.isArray(b.views.daily)
    ? b.views.daily
        .filter((d: any) => d && typeof d.date === 'string')
        .map((d: any) => ({ date: d.date, views: n(d.views) }))
    : [];
  return {
    range: { days: n(b.range.days), start: String(b.range.start ?? ''), end: String(b.range.end ?? '') },
    views: {
      total: n(b.views.total),
      previousPeriod: n(b.views.previousPeriod),
      changePercent: typeof b.views.changePercent === 'number' ? b.views.changePercent : null,
      signedInViewers: n(b.views.signedInViewers),
      daily: fillDaily(daily, String(b.range.start ?? ''), String(b.range.end ?? '')),
      topReferrers: Array.isArray(b.views.topReferrers)
        ? b.views.topReferrers
            .filter((r: any) => r && typeof r.host === 'string')
            .map((r: any) => ({ host: r.host, views: n(r.views) }))
        : [],
    },
    funnel: {
      applications: n(b.funnel.applications),
      pending: n(b.funnel.pending),
      accepted: n(b.funnel.accepted),
      rejected: n(b.funnel.rejected),
      withdrawn: n(b.funnel.withdrawn),
      completed: n(b.funnel.completed),
      acceptanceRate: typeof b.funnel.acceptanceRate === 'number' ? b.funnel.acceptanceRate : null,
      earned: n(b.funnel.earned),
    },
  };
}

export async function fetchPortfolioAnalytics(
  days: AnalyticsRange,
  fetchImpl: Fetch = (...a) => fetch(...a),
): Promise<AnalyticsResult> {
  try {
    const res = await fetchImpl(`/api/creators/me/analytics?days=${days}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (res.status === 401) return { kind: 'signed-out' };
    if (res.status === 404) return { kind: 'no-profile' };
    if (!res.ok) return { kind: 'error', message: 'Could not load analytics.' };
    const data = parseAnalytics(await res.json());
    return data ? { kind: 'ok', data } : { kind: 'error', message: 'Unexpected analytics response.' };
  } catch {
    return { kind: 'error', message: 'Network error. Check your connection and try again.' };
  }
}

/** Fire-and-forget profile view. Only the referrer's origin is sent, never the full URL. */
export function trackProfileView(creatorId: string, referrer: string, fetchImpl: Fetch = (...a) => fetch(...a)): void {
  let ref: string | undefined;
  try {
    ref = referrer ? new URL(referrer).origin : undefined;
  } catch {
    ref = undefined;
  }
  void fetchImpl(`/api/creators/${encodeURIComponent(creatorId)}/views`, {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ref ? { referrer: ref } : {}),
  }).catch(() => undefined);
}

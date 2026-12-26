import { describe, expect, it, vi } from 'vitest';
import { fetchPortfolioAnalytics, fillDaily, parseAnalytics, trackProfileView } from './portfolio-client';

const body = {
  range: { days: 7, start: '2026-01-01T00:00:00Z', end: '2026-01-04T00:00:00Z' },
  views: {
    total: 12,
    previousPeriod: 8,
    changePercent: 50,
    signedInViewers: 3,
    daily: [{ date: '2026-01-01', views: 5 }, { date: '2026-01-03', views: 7 }],
    topReferrers: [{ host: 'x.com', views: 6 }, { bad: true }],
  },
  funnel: { applications: 10, pending: 2, accepted: 4, rejected: 3, withdrawn: 1, completed: 2, acceptanceRate: 57.1, earned: 4200 },
};

describe('parseAnalytics', () => {
  it('fills missing days with zeros and drops junk referrers', () => {
    const a = parseAnalytics(body)!;
    expect(a.views.daily).toEqual([
      { date: '2026-01-01', views: 5 },
      { date: '2026-01-02', views: 0 },
      { date: '2026-01-03', views: 7 },
      { date: '2026-01-04', views: 0 },
    ]);
    expect(a.views.topReferrers).toEqual([{ host: 'x.com', views: 6 }]);
    expect(a.funnel.acceptanceRate).toBe(57.1);
  });

  it('keeps null change and rate (no previous data)', () => {
    const a = parseAnalytics({ ...body, views: { ...body.views, changePercent: null }, funnel: { ...body.funnel, acceptanceRate: null } })!;
    expect(a.views.changePercent).toBeNull();
    expect(a.funnel.acceptanceRate).toBeNull();
  });

  it('rejects incomplete bodies', () => {
    expect(parseAnalytics({ views: {} })).toBeNull();
  });
});

describe('fillDaily', () => {
  it('returns the input for bad ranges', () => {
    const d = [{ date: '2026-01-01', views: 1 }];
    expect(fillDaily(d, 'x', 'y')).toBe(d);
  });
});

describe('fetchPortfolioAnalytics', () => {
  it('maps statuses to states', async () => {
    const mk = (status: number, b = '{}') => vi.fn().mockResolvedValue(new Response(b, { status }));
    expect((await fetchPortfolioAnalytics(30, mk(401))).kind).toBe('signed-out');
    expect((await fetchPortfolioAnalytics(30, mk(404))).kind).toBe('no-profile');
    expect((await fetchPortfolioAnalytics(30, mk(500))).kind).toBe('error');
    const ok = mk(200, JSON.stringify(body));
    expect((await fetchPortfolioAnalytics(7, ok)).kind).toBe('ok');
    expect(ok.mock.calls[0][0]).toBe('/api/creators/me/analytics?days=7');
    expect((await fetchPortfolioAnalytics(7, vi.fn().mockRejectedValue(new Error('x')))).kind).toBe('error');
  });
});

describe('trackProfileView', () => {
  it('sends only the referrer origin', () => {
    const f = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    trackProfileView('alex', 'https://x.com/some/path?secret=1', f);
    expect(f.mock.calls[0][0]).toBe('/api/creators/alex/views');
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ referrer: 'https://x.com' });
  });

  it('omits an empty or invalid referrer and swallows errors', () => {
    const f = vi.fn().mockRejectedValue(new Error('offline'));
    expect(() => trackProfileView('alex', 'not a url', f)).not.toThrow();
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({});
  });
});

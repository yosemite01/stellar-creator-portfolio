import { describe, expect, it } from 'vitest';
import {
  computePortfolioAnalytics,
  hasAnalyticsData,
  type PortfolioAnalyticsInput,
} from '../server/services/portfolio-analytics';

describe('portfolio analytics', () => {
  it('reports no data for a new creator with an empty portfolio', () => {
    const input: PortfolioAnalyticsInput = {
      views: [],
      projects: [],
      range: '30d',
    };

    const analytics = computePortfolioAnalytics(input);

    expect(hasAnalyticsData(analytics)).toBe(false);
    expect(analytics.totalViews).toBe(0);
    expect(analytics.viewsByDay).toEqual([]);
  });

  it('computes real analytics for a populated portfolio', () => {
    const input: PortfolioAnalyticsInput = {
      views: [
        { date: '2024-01-01', count: 3 },
        { date: '2024-01-02', count: 5 },
      ],
      projects: [{ id: 'p1', title: 'Project One', views: 8 }],
      range: '30d',
    };

    const analytics = computePortfolioAnalytics(input);

    expect(hasAnalyticsData(analytics)).toBe(true);
    expect(analytics.totalViews).toBe(8);
    expect(analytics.viewsByDay).toHaveLength(2);
    expect(analytics.topProjects[0]).toMatchObject({ id: 'p1', views: 8 });
  });

  it('handles views without matching projects without throwing', () => {
    const input: PortfolioAnalyticsInput = {
      views: [{ date: '2024-01-01', count: 2 }],
      projects: [],
      range: '7d',
    };

    const analytics = computePortfolioAnalytics(input);

    expect(analytics.totalViews).toBe(2);
    expect(analytics.topProjects).toEqual([]);
  });
});

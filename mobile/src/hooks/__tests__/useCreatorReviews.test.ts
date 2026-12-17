/**
 * Mapping + fetch for RatingScreen's real data (#1921).
 */
const mockGetReputation = jest.fn();
const mockGetReviews = jest.fn();
jest.mock('../../services/ApiClient', () => ({
  apiClient: {
    getCreatorReputation: (...a: unknown[]) => mockGetReputation(...a),
    getReviews: (...a: unknown[]) => mockGetReviews(...a),
  },
}));

import { fetchCreatorReviews, toSummary, toReview, REVIEWS_PAGE_SIZE } from '../useCreatorReviews';

describe('useCreatorReviews helpers', () => {
  it('fetches summary and first page of reviews from the API', async () => {
    mockGetReputation.mockResolvedValue({
      aggregation: { totalReviews: 2, averageRating: 4.5, starCounts: { '5': 1, '4': 1 } },
      recentReviews: [],
    });
    mockGetReviews.mockResolvedValue({
      items: [
        { id: 'r1', creatorId: 'c1', rating: 5, title: 'Great', body: 'b', reviewerName: 'Ann', createdAt: '2026-01-01T00:00:00Z', verified: true },
      ],
      pagination: { page: 1, limit: REVIEWS_PAGE_SIZE, total: 2, totalPages: 1 },
    });

    const res = await fetchCreatorReviews('c1');

    expect(mockGetReviews).toHaveBeenCalledWith(
      expect.objectContaining({ creatorId: 'c1', page: 1, limit: REVIEWS_PAGE_SIZE }),
    );
    expect(res.summary).toEqual({
      average: 4.5,
      totalCount: 2,
      distribution: { 5: 1, 4: 1, 3: 0, 2: 0, 1: 0 },
    });
    expect(res.reviews[0]).toMatchObject({ id: 'r1', reviewerName: 'Ann', isVerifiedPurchase: true });
  });

  it('propagates API errors so the screen can show its error state', async () => {
    mockGetReputation.mockRejectedValue(new Error('boom'));
    mockGetReviews.mockResolvedValue({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    await expect(fetchCreatorReviews('c1')).rejects.toThrow('boom');
  });

  it('maps empty aggregations', () => {
    expect(toSummary({ totalReviews: 0, averageRating: 0, starCounts: {} }).totalCount).toBe(0);
    expect(
      toReview({ id: 'x', creatorId: 'c', rating: 3, title: 't', body: 'b', reviewerName: 'n', createdAt: 'd', verified: false })
        .isVerifiedPurchase,
    ).toBe(false);
  });
});

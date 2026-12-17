/**
 * useCreatorReviews — real ratings/reviews for RatingScreen (#1921).
 *
 * Summary comes from the creator reputation endpoint, reviews from the
 * paginated reviews endpoint, both via the shared ApiClient. The first page
 * and summary are cached offline (useOfflineData); further pages are fetched
 * on demand with loadMore().
 */
import { useCallback, useEffect, useState } from 'react';
import { apiClient, type Review as ApiReview } from '../services/ApiClient';
import type { RatingSummary, Review } from '../types';
import { useOfflineData } from './useOfflineData';

export const REVIEWS_PAGE_SIZE = 20;
const REVIEWS_CACHE_TTL_MS = 60 * 60 * 1000;

export interface CreatorReviewsPage {
  summary: RatingSummary;
  reviews: Review[];
  page: number;
  totalPages: number;
}

export function toReview(r: ApiReview): Review {
  return {
    id: r.id,
    creatorId: r.creatorId,
    reviewerId: '',
    reviewerName: r.reviewerName,
    rating: r.rating,
    title: r.title,
    body: r.body,
    isVerifiedPurchase: Boolean(r.verified),
    helpfulCount: 0,
    notHelpfulCount: 0,
    status: 'APPROVED',
    createdAt: r.createdAt,
    updatedAt: r.createdAt,
  };
}

export function toSummary(agg: {
  totalReviews: number;
  averageRating: number;
  starCounts: Record<string, number>;
}): RatingSummary {
  const star = (n: number) => Number(agg.starCounts?.[String(n)] ?? 0);
  return {
    average: agg.averageRating ?? 0,
    totalCount: agg.totalReviews ?? 0,
    distribution: { 5: star(5), 4: star(4), 3: star(3), 2: star(2), 1: star(1) },
  };
}

export async function fetchCreatorReviews(creatorId: string, page = 1): Promise<CreatorReviewsPage> {
  const [reputation, list] = await Promise.all([
    apiClient.getCreatorReputation(creatorId),
    apiClient.getReviews({
      creatorId,
      page,
      limit: REVIEWS_PAGE_SIZE,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    }),
  ]);
  return {
    summary: toSummary(reputation.aggregation),
    reviews: list.items.map(toReview),
    page: list.pagination.page,
    totalPages: list.pagination.totalPages,
  };
}

export function useCreatorReviews(creatorId?: string) {
  const fetcher = useCallback(async () => {
    if (!creatorId) throw new Error('No creator selected');
    return fetchCreatorReviews(creatorId, 1);
  }, [creatorId]);

  const first = useOfflineData<CreatorReviewsPage>(`reviews:${creatorId ?? 'none'}`, fetcher, {
    ttlMs: REVIEWS_CACHE_TTL_MS,
    skipFetch: !creatorId,
  });

  const [extra, setExtra] = useState<Review[]>([]);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  // Reset extra pages whenever the first page is (re)loaded.
  useEffect(() => {
    setExtra([]);
    setPage(1);
  }, [first.data]);

  const totalPages = first.data?.totalPages ?? 1;
  const hasMore = page < totalPages;

  const loadMore = useCallback(async () => {
    if (!creatorId || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const next = await apiClient.getReviews({
        creatorId,
        page: page + 1,
        limit: REVIEWS_PAGE_SIZE,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      });
      setExtra((prev) => [...prev, ...next.items.map(toReview)]);
      setPage(next.pagination.page);
    } catch (err) {
      setLoadMoreError(err instanceof Error ? err.message : 'Failed to load more reviews');
    } finally {
      setLoadingMore(false);
    }
  }, [creatorId, loadingMore, hasMore, page]);

  return {
    summary: first.data?.summary ?? null,
    reviews: first.data ? [...first.data.reviews, ...extra] : [],
    isLoading: first.isLoading,
    isStale: first.isStale,
    error: first.error,
    refetch: first.refetch,
    loadMore,
    loadingMore,
    loadMoreError,
    hasMore,
  };
}

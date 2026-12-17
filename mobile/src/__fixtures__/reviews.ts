/**
 * Review fixtures — test/story use only (#1921). Never import from app code.
 */
import type { RatingSummary, Review } from '../types';

export const MOCK_SUMMARY: RatingSummary = {
  average: 4.3,
  totalCount: 128,
  distribution: { 5: 72, 4: 31, 3: 14, 2: 7, 1: 4 },
};

export const MOCK_REVIEWS: Review[] = Array.from({ length: 12 }, (_, i) => ({
  id: `rev-${i}`,
  creatorId: 'creator-1',
  reviewerId: `user-${i}`,
  reviewerName: ['Alice Chen', 'Bob Martinez', 'Chloe Kim', 'David Osei', 'Eva Müller'][i % 5],
  reviewerAvatar: undefined,
  rating: [5, 4, 5, 3, 4, 5, 2, 4, 5, 4, 3, 5][i],
  title: ['Exceptional work!', 'Great collaboration', 'Highly recommend', 'Good but slow', 'Outstanding quality'][i % 5],
  body: 'The creator delivered exactly what was promised, on time and with excellent communication throughout the project.',
  isVerifiedPurchase: i % 3 === 0,
  helpfulCount: i,
  notHelpfulCount: 0,
  status: 'APPROVED' as const,
  createdAt: new Date(Date.UTC(2026, 0, 30 - i)).toISOString(),
  updatedAt: new Date(Date.UTC(2026, 0, 30 - i)).toISOString(),
}));

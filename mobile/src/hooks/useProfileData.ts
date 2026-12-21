/**
 * useProfileData — real profile data for ProfileScreen (#1920).
 *
 * Loads the creator record and reputation for `userId` (defaults to the
 * signed-in user) through the shared ApiClient, cached offline via
 * useOfflineData so the last profile still renders without a connection.
 */
import { useCallback } from 'react';
import { apiClient, type Creator } from '../services/ApiClient';
import { useAuthStore } from '../store/authStore';
import { useOfflineData } from './useOfflineData';

export type ProfileBadgeType = 'verified' | 'expert' | 'top-rated';

export interface ProfileViewModel {
  id: string;
  name: string;
  title: string;
  bio: string;
  avatar?: string;
  initials: string;
  badges: Array<{ type: ProfileBadgeType; label: string }>;
  stats: Array<{ label: string; value: string }>;
  skills: string[];
}

export interface ProfileApiData {
  creator: Creator;
  reputation: { totalReviews: number; averageRating: number } | null;
}

/** 24h — profile data changes rarely; stale cache is still shown offline. */
const PROFILE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '';
  return (first + last).toUpperCase();
}

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

/** Pure mapping from API payload to what the screen renders. */
export function toProfileViewModel({ creator, reputation }: ProfileApiData): ProfileViewModel {
  const reviewCount = reputation?.totalReviews ?? creator.reviewCount ?? 0;
  const rating = reputation?.averageRating ?? creator.rating ?? 0;
  const badges: ProfileViewModel['badges'] = [];
  if (reviewCount > 0) badges.push({ type: 'verified', label: 'Verified' });
  if (rating >= 4.8 && reviewCount >= 10) badges.push({ type: 'top-rated', label: 'Top Rated' });
  if ((creator.skills?.length ?? 0) >= 5 && rating >= 4.5) badges.push({ type: 'expert', label: 'Expert' });

  return {
    id: creator.id,
    name: creator.name,
    title: creator.title || creator.discipline,
    bio: creator.bio ?? '',
    avatar: creator.avatar || undefined,
    initials: initialsOf(creator.name),
    badges,
    stats: [
      { label: 'Reviews', value: compact(reviewCount) },
      { label: 'Rating', value: reviewCount > 0 ? rating.toFixed(1) : '–' },
      { label: 'Skills', value: String(creator.skills?.length ?? 0) },
    ],
    skills: creator.skills ?? [],
  };
}

export async function fetchProfile(userId: string): Promise<ProfileViewModel> {
  const [creator, reputation] = await Promise.all([
    apiClient.getCreator(userId),
    apiClient
      .getCreatorReputation(userId)
      .then((r) => r.aggregation)
      .catch(() => null), // reputation is optional; the profile still renders
  ]);
  return toProfileViewModel({ creator, reputation });
}

export function useProfileData(userId?: string) {
  const ownId = useAuthStore((s) => s.user?.id);
  const id = userId ?? ownId ?? null;

  const fetcher = useCallback(async () => {
    if (!id) throw new Error('Not signed in');
    return fetchProfile(id);
  }, [id]);

  const result = useOfflineData<ProfileViewModel>(`profile:${id ?? 'anonymous'}`, fetcher, {
    ttlMs: PROFILE_CACHE_TTL_MS,
    skipFetch: !id,
  });

  return { ...result, isSignedIn: Boolean(id) };
}

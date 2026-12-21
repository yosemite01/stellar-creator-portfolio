/**
 * useFreelancerDirectory — creator directory from `GET /api/creators`
 * (issue #1923), via the shared API client, cached for offline viewing.
 */
import { apiClient, type CreatorProfilePayload } from '../services/ApiClient';
import { useOfflineData } from './useOfflineData';

export interface Freelancer {
  id: string;
  name: string;
  title: string;
  discipline: string;
  bio: string;
  skills: string[];
  stats?: { projects: number; clients: number; experience: number };
  hourlyRate?: number;
  availability?: 'available' | 'limited' | 'unavailable';
  rating?: number;
  reviewCount?: number;
  responseTime?: string;
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export function toFreelancer(p: CreatorProfilePayload, now = Date.now()): Freelancer {
  const discipline = p.discipline ?? 'Other';
  const firstActive = p.firstActiveAt ? Date.parse(p.firstActiveAt) : NaN;
  return {
    id: p.id,
    name: p.displayName,
    title: discipline,
    discipline,
    bio: p.bio ?? '',
    skills: p.skills ?? [],
    stats: {
      projects: p.completedProjects,
      // The directory API does not expose a distinct-client count.
      clients: 0,
      experience: Number.isFinite(firstActive) ? Math.max(0, Math.floor((now - firstActive) / YEAR_MS)) : 0,
    },
    hourlyRate: p.hourlyRate ?? undefined,
    availability: p.acceptingWork ? 'available' : 'unavailable',
    rating: p.rating > 0 ? p.rating : undefined,
  };
}

export async function fetchFreelancers(): Promise<Freelancer[]> {
  const { data } = await apiClient.getCreatorDirectory({ limit: 100 });
  return data.map((p) => toFreelancer(p));
}

export function useFreelancerDirectory() {
  return useOfflineData<Freelancer[]>('freelancer-directory', fetchFreelancers, {
    ttlMs: 5 * 60 * 1000,
  });
}

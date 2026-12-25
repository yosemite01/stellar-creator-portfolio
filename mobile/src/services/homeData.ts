/**
 * Home screen data, from the same APIs as the Bounties and Creators screens:
 * open bounties (`GET /api/v1/bounties`) and the creator directory
 * (`GET /api/creators`). Each half fails independently; Home only errors
 * when both do.
 */
import { apiClient, type Bounty, type CreatorProfilePayload } from './ApiClient';
import type { CreatorSummary, HomeData, MetricCard, ProjectBountyItem } from '../types';

const FEATURED_CREATORS = 6;
const LATEST_BOUNTIES = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

export function dueLabel(deadline: string, now: number = Date.now()): string {
  const ms = new Date(deadline).getTime() - now;
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'Closed';
  const days = Math.ceil(ms / DAY_MS);
  return days === 1 ? '1 day left' : `${days} days left`;
}

export function bountyToItem(b: Bounty, now: number = Date.now()): ProjectBountyItem {
  return {
    id: b.id,
    kind: 'bounty',
    title: b.title,
    subtitle: [b.category, b.difficulty].filter(Boolean).join(' · '),
    reward: b.budget.toLocaleString(),
    due: dueLabel(b.deadline, now),
    status: b.status === 'open' ? 'Live' : b.status === 'in-progress' ? 'In progress' : 'Completed',
    tags: (b.tags ?? []).slice(0, 3),
  };
}

export function creatorToSummary(c: CreatorProfilePayload): CreatorSummary {
  return {
    id: c.id,
    name: c.displayName,
    headline: c.bio ?? '',
    discipline: c.discipline ?? '',
    rating: c.rating ?? 0,
    completedProjects: c.completedProjects ?? 0,
    tags: (c.skills ?? []).slice(0, 3),
  };
}

export async function fetchHomeData(): Promise<HomeData> {
  const [bountiesResult, creatorsResult] = await Promise.allSettled([
    apiClient.getBounties({ page: 1, limit: LATEST_BOUNTIES }),
    apiClient.getCreatorDirectory({ limit: FEATURED_CREATORS }),
  ]);

  if (bountiesResult.status === 'rejected' && creatorsResult.status === 'rejected') {
    throw bountiesResult.reason instanceof Error
      ? bountiesResult.reason
      : new Error('Unable to load home data');
  }

  const bounties = bountiesResult.status === 'fulfilled' ? bountiesResult.value : null;
  const creators =
    creatorsResult.status === 'fulfilled'
      ? creatorsResult.value.data.map(creatorToSummary).sort((a, b) => b.rating - a.rating)
      : [];

  const quickMetrics: MetricCard[] = [];
  if (bounties) {
    quickMetrics.push({
      id: 'open-bounties',
      label: 'Open bounties',
      value: bounties.pagination.total,
      unit: '',
    });
  }
  if (creatorsResult.status === 'fulfilled') {
    quickMetrics.push({
      id: 'accepting-work',
      label: 'Featured creators accepting work',
      value: creatorsResult.value.data.filter((c) => c.acceptingWork).length,
      unit: '',
    });
  }

  return {
    featuredCreators: creators,
    quickMetrics,
    projectBountyItems: (bounties?.items ?? []).map((b) => bountyToItem(b)),
  };
}

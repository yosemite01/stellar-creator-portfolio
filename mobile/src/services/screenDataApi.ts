/**
 * Typed data access for mobile screens that previously rendered hardcoded
 * mock constants (#1924 CreatorProfile, #1925 FocusTimer, #1926 Activity
 * timeline, #1927 DetailsView).
 *
 * Every function goes through the shared `apiClient` and maps the backend
 * shape to the view model the screen renders. Screens wrap these with
 * `useOfflineData` so the last good response is cached for offline viewing.
 * Mock data lives only in `src/test-fixtures/screenMocks.ts`.
 */

import { apiClient, type Bounty, type Creator } from './ApiClient';
import type { ActivityEvent, ActivityEventType } from '../types';

// ─── Creator profile (#1924) ───────────────────────────────────────────────────

export interface CreatorProject {
  id: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  year: number;
}

export interface CreatorService {
  id: string;
  name: string;
  description: string;
  basePrice: number;
  deliveryTime: number;
  rating: number;
  reviewCount: number;
}

export interface CreatorProfile {
  id: string;
  name: string;
  title: string;
  discipline: string;
  bio: string;
  tagline: string;
  linkedIn?: string;
  twitter?: string;
  portfolio?: string;
  skills: string[];
  projects: CreatorProject[];
  services?: CreatorService[];
  stats?: { projects: number; clients: number; experience: number };
  hourlyRate?: number;
  responseTime?: string;
  availability?: 'available' | 'limited' | 'unavailable';
  rating?: number;
  reviewCount?: number;
}

/** The creators endpoint may include optional profile extras beyond `Creator`. */
type CreatorResponse = Creator & Partial<Omit<CreatorProfile, keyof Creator>>;

export function toCreatorProfile(c: CreatorResponse): CreatorProfile {
  return {
    id: c.id,
    name: c.name,
    title: c.title ?? '',
    discipline: c.discipline ?? '',
    bio: c.bio ?? '',
    tagline: c.tagline ?? '',
    linkedIn: c.linkedIn,
    twitter: c.twitter,
    portfolio: c.portfolio,
    skills: c.skills ?? [],
    projects: c.projects ?? [],
    services: c.services,
    stats: c.stats,
    hourlyRate: c.hourlyRate,
    responseTime: c.responseTime,
    availability: c.availability,
    rating: c.rating,
    reviewCount: c.reviewCount,
  };
}

export async function fetchCreatorProfile(creatorId: string): Promise<CreatorProfile> {
  const creator = (await apiClient.getCreator(creatorId)) as CreatorResponse;
  return toCreatorProfile(creator);
}

// ─── Focus timer bounties (#1925) ──────────────────────────────────────────────

export interface BountyOption {
  id: string;
  title: string;
}

/** Bounties a focus session can be attached to (open or in progress). */
export async function fetchFocusBounties(limit = 50): Promise<BountyOption[]> {
  const page = await apiClient.getBounties({ limit });
  return (page.items ?? [])
    .filter((b: Bounty) => b.status !== 'completed')
    .map((b: Bounty) => ({ id: b.id, title: b.title }));
}

// ─── Activity timeline (#1926) ─────────────────────────────────────────────────

const KNOWN_EVENT_TYPES: ReadonlySet<ActivityEventType> = new Set<ActivityEventType>([
  'bounty_posted', 'bounty_applied', 'bounty_accepted', 'bounty_rejected', 'bounty_completed',
  'review_received', 'review_left', 'payment_received', 'payment_sent',
  'message_received', 'profile_viewed', 'match_found', 'dispute_opened', 'dispute_resolved',
]);

/** Maps a backend notification type onto a timeline event type. */
export function toActivityEventType(type: string): ActivityEventType {
  const t = type.toLowerCase().replace(/[.\s-]/g, '_');
  if (KNOWN_EVENT_TYPES.has(t as ActivityEventType)) return t as ActivityEventType;
  if (t.startsWith('application') || t.includes('applied')) return 'bounty_applied';
  if (t.startsWith('bounty')) return 'bounty_posted';
  if (t.startsWith('payment') || t.startsWith('escrow')) return 'payment_received';
  if (t.startsWith('review')) return 'review_received';
  if (t.startsWith('dispute')) return 'dispute_opened';
  return 'message_received';
}

export interface ActivityNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  bountyId?: string;
  applicationId?: string;
  createdAt: string;
}

export function toActivityEvent(n: ActivityNotification): ActivityEvent {
  return {
    id: n.id,
    type: toActivityEventType(n.type),
    title: n.title,
    subtitle: n.body || undefined,
    relatedId: n.bountyId ?? n.applicationId,
    read: n.read,
    createdAt: n.createdAt,
  };
}

export async function fetchActivityEvents(limit = 50, offset = 0): Promise<ActivityEvent[]> {
  const page = await apiClient.getActivities({ limit, offset });
  return (page.items ?? []).map(toActivityEvent);
}

export async function markActivityRead(id: string): Promise<void> {
  await apiClient.markActivityRead(id);
}

// ─── Details view (#1927) ──────────────────────────────────────────────────────

export interface DetailsItem {
  id: string;
  title: string;
  description: string;
  images?: string[];
  metrics?: Array<{ label: string; value: string | number }>;
  tags?: string[];
}

export function bountyToDetails(b: Bounty): DetailsItem {
  return {
    id: b.id,
    title: b.title,
    description: b.description,
    metrics: [
      { label: 'Budget', value: b.budget },
      { label: 'Deadline', value: new Date(b.deadline).toLocaleDateString() },
      { label: 'Difficulty', value: b.difficulty },
      { label: 'Applicants', value: b.applicants },
    ],
    tags: [b.category, ...(b.tags ?? [])].filter(Boolean),
  };
}

export async function fetchDetails(itemId: string): Promise<DetailsItem> {
  return bountyToDetails(await apiClient.getBounty(itemId));
}

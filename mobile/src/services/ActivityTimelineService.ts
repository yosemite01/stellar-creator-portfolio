/**
 * ActivityTimelineService
 *
 * Manages activity timeline data with optimized performance and caching.
 * Provides native 60fps rendering support.
 */

import type { ActivityEvent, ActivityEventType, ActivitySummary, ActivityFilterType } from '../types';
import { fetchActivityEvents } from './screenDataApi';

// ─── Constants ─────────────────────────────────────────────────────────────────

const INITIAL_PAGE_SIZE = 20;
const PAGE_SIZE = 30;
const CACHE_TTL = 30000; // 30 seconds

// ─── Service Class ─────────────────────────────────────────────────────────────

export class ActivityTimelineService {
  private events: ActivityEvent[] = [];
  private cache: Map<string, { data: ActivityEvent[] | ActivitySummary; timestamp: number }> = new Map();
  private lastFetch: number = 0;

  // ─── Constructor ───────────────────────────────────────────────────────────

  constructor(initialEvents: ActivityEvent[] = []) {
    this.events = initialEvents;
  }

  // ─── Data Management ─────────────────────────────────────────────────────

  /** Drop cached API responses so the next fetch hits the server. */
  clearCache(): void {
    this.cache.clear();
  }

  /** Get all events */
  getEvents(): ActivityEvent[] {
    return [...this.events];
  }

  /** Add event */
  addEvent(event: ActivityEvent): void {
    this.events = [event, ...this.events];
    this.cache.clear();
  }

  /** Mark event as read */
  markAsRead(eventId: string): void {
    this.events = this.events.map(e =>
      e.id === eventId ? { ...e, read: true } : e
    );
    this.cache.clear();
  }

  /** Mark all events as read */
  markAllAsRead(): void {
    this.events = this.events.map(e => ({ ...e, read: true }));
    this.cache.clear();
  }

  /** Clear events */
  clear(): void {
    this.events = [];
    this.cache.clear();
  }

  // ─── Filtering ─────────────────────────────────────────────────────────────

  /** Filter events by type */
  filterByType(events: ActivityEvent[], type: ActivityFilterType): ActivityEvent[] {
    const typeMap: Record<ActivityFilterType, ActivityEventType[] | null> = {
      all: null,
      bounties: ['bounty_posted', 'bounty_applied', 'bounty_accepted', 'bounty_rejected', 'bounty_completed'],
      reviews: ['review_received', 'review_left'],
      payments: ['payment_received', 'payment_sent'],
      messages: ['message_received'],
      applications: ['bounty_applied', 'bounty_accepted', 'bounty_rejected'],
    };

    const allowedTypes = typeMap[type];
    return allowedTypes ? events.filter(e => allowedTypes.includes(e.type)) : events;
  }

  // ─── Summary Calculation ───────────────────────────────────────────────────

  /** Calculate summary from events */
  calculateSummary(events: ActivityEvent[]): ActivitySummary {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    let weeklyEarnings = 0;
    let weeklyBounties = 0;

    events.forEach(e => {
      if (e.createdAt && new Date(e.createdAt) >= weekAgo) {
        if (e.amount) {
          weeklyEarnings += e.amount;
        }
        if (e.type.startsWith('bounty_') && e.type !== 'bounty_applied' && e.type !== 'bounty_rejected') {
          weeklyBounties++;
        }
      }
    });

    return {
      totalEvents: events.length,
      unreadCount: events.filter(e => !e.read).length,
      weeklyEarnings,
      weeklyBounties,
    };
  }

  // ─── Section Grouping ──────────────────────────────────────────────────────

  /** Group events into timeline sections */
  groupIntoSections(events: ActivityEvent[]): Record<string, ActivityEvent[]> {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today.getTime() - 86400000);
    const weekAgo = new Date(today.getTime() - 7 * 86400000);

    const buckets: Record<string, ActivityEvent[]> = {
      today: [],
      yesterday: [],
      thisWeek: [],
      older: [],
    };

    events.forEach(evt => {
      const d = new Date(evt.createdAt);
      const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      if (day >= today) {
        buckets.today.push(evt);
      } else if (day >= yesterday) {
        buckets.yesterday.push(evt);
      } else if (day >= weekAgo) {
        buckets.thisWeek.push(evt);
      } else {
        buckets.older.push(evt);
      }
    });

    return buckets;
  }

  // ─── API Integration ───────────────────────────────────────────────────────

  /** Fetch events from the notifications API (#1926); responses are cached for CACHE_TTL. */
  async fetchEvents(limit: number = PAGE_SIZE, offset: number = 0): Promise<ActivityEvent[]> {
    const cacheKey = `events_${limit}_${offset}`;
    const cached = this.cache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data as ActivityEvent[];
    }

    const events = await fetchActivityEvents(limit, offset);
    this.cache.set(cacheKey, { data: events, timestamp: Date.now() });
    if (offset === 0) this.events = events;

    return events;
  }

  /** Fetch paginated events */
  async fetchPaginated(page: number = 1, filter: ActivityFilterType = 'all'): Promise<ActivityEvent[]> {
    const offset = (page - 1) * PAGE_SIZE;
    const events = await this.fetchEvents(PAGE_SIZE, offset);

    return this.filterByType(events, filter);
  }

  /** Get summary (cached) */
  async getSummary(): Promise<ActivitySummary> {
    const cacheKey = 'summary';
    const cached = this.cache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data as ActivitySummary;
    }

    const summary = this.calculateSummary(this.events);
    this.cache.set(cacheKey, { data: summary, timestamp: Date.now() });

    return summary;
  }
}

// ─── Singleton Instance ────────────────────────────────────────────────────────

export const activityTimelineService = new ActivityTimelineService();

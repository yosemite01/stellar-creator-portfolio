/**
 * Normalise notifications from GET /api/notifications and from the realtime
 * socket into one shape for the notification center.
 *
 * The REST API returns `{ id, title, body, read, createdAt, bountyId,
 * applicationId, actionUrl? }`; older socket payloads used `{ status,
 * timestamp, type, actionUrl }`. Anything malformed is dropped rather than
 * rendered as "Invalid Date".
 */

export type NotificationKind = 'application' | 'milestone' | 'payment' | 'dispute' | 'message' | 'bounty' | 'info';

export interface CenterNotification {
  id: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: Date;
  kind: NotificationKind;
  /** Same-origin path to open, or undefined. */
  href?: string;
}

const KIND_RULES: [NotificationKind, RegExp][] = [
  ['dispute', /disput/i],
  ['payment', /(payment|paid|payout|released|refund)/i],
  ['milestone', /milestone/i],
  ['application', /(applica|applied|accepted|rejected|withdr|filled)/i],
  ['message', /message/i],
  ['bounty', /bounty/i],
];

const LEGACY_KIND: Record<string, NotificationKind> = {
  application: 'application',
  bounty: 'bounty',
  message: 'message',
  alert: 'dispute',
};

export function inferKind(title: string, body = '', legacyType?: unknown): NotificationKind {
  if (typeof legacyType === 'string' && LEGACY_KIND[legacyType]) return LEGACY_KIND[legacyType];
  const text = `${title} ${body}`;
  return KIND_RULES.find(([, re]) => re.test(text))?.[0] ?? 'info';
}

/** Only allow same-origin relative paths; blocks `javascript:` and off-site links. */
export function safeHref(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) return undefined;
  return trimmed;
}

export function normalizeNotification(raw: unknown): CenterNotification | null {
  if (!raw || typeof raw !== 'object') return null;
  const n = raw as Record<string, unknown>;
  if (typeof n.id !== 'string' || typeof n.title !== 'string') return null;

  const dateSource = n.createdAt ?? n.timestamp;
  const createdAt = new Date(typeof dateSource === 'string' || typeof dateSource === 'number' ? dateSource : NaN);
  if (Number.isNaN(createdAt.getTime())) return null;

  const body = typeof n.body === 'string' ? n.body : '';
  const read = typeof n.read === 'boolean' ? n.read : n.status === 'read' || n.status === 'archived';
  const kind = inferKind(n.title, body, n.type);

  let href = safeHref(n.actionUrl);
  if (!href && typeof n.bountyId === 'string' && n.bountyId) {
    href = kind === 'milestone' || kind === 'payment' || kind === 'dispute'
      ? '/dashboard/escrows'
      : `/bounties/${encodeURIComponent(n.bountyId)}`;
  }

  return { id: n.id, title: n.title, body, read, createdAt, kind, href };
}

export function normalizeList(payload: unknown): CenterNotification[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { notifications?: unknown }).notifications)
      ? (payload as { notifications: unknown[] }).notifications
      : [];
  return list
    .map(normalizeNotification)
    .filter((n): n is CenterNotification => n !== null)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** Insert or replace by id, keeping newest first. */
export function upsertNotification(list: CenterNotification[], n: CenterNotification): CenterNotification[] {
  return [n, ...list.filter((x) => x.id !== n.id)].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export type DayGroup = 'Today' | 'Yesterday' | 'Earlier';

export function groupByDay(list: CenterNotification[], now = new Date()): [DayGroup, CenterNotification[]][] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  const yesterday = today - 86_400_000;
  const groups: Record<DayGroup, CenterNotification[]> = { Today: [], Yesterday: [], Earlier: [] };
  for (const n of list) {
    const t = n.createdAt.getTime();
    groups[t >= today ? 'Today' : t >= yesterday ? 'Yesterday' : 'Earlier'].push(n);
  }
  return (['Today', 'Yesterday', 'Earlier'] as DayGroup[]).filter((g) => groups[g].length).map((g) => [g, groups[g]]);
}

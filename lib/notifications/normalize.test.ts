import { describe, expect, it } from 'vitest';
import { groupByDay, inferKind, normalizeList, normalizeNotification, safeHref, upsertNotification } from './normalize';

describe('normalizeNotification', () => {
  it('reads the REST shape and derives a link from the bounty', () => {
    const n = normalizeNotification({
      id: 'n1',
      title: 'New application',
      body: 'Ada applied to Logo design',
      read: false,
      createdAt: '2026-01-02T10:00:00Z',
      bountyId: 'b 1',
      applicationId: 'a1',
    });
    expect(n).toMatchObject({ id: 'n1', read: false, kind: 'application', href: '/bounties/b%201' });
    expect(n!.createdAt.toISOString()).toBe('2026-01-02T10:00:00.000Z');
  });

  it('sends milestone and payment notifications to the escrow dashboard', () => {
    expect(normalizeNotification({ id: 'n', title: 'Milestone submitted', createdAt: 1, bountyId: 'b' })!.href).toBe('/dashboard/escrows');
    expect(normalizeNotification({ id: 'n', title: 'Payment released', createdAt: 1, bountyId: 'b' })!.kind).toBe('payment');
  });

  it('prefers an explicit same-origin actionUrl', () => {
    expect(
      normalizeNotification({ id: 'n', title: 'Dispute opened', createdAt: 1, actionUrl: '/dashboard/escrows?escrow=e1', bountyId: 'b' })!.href,
    ).toBe('/dashboard/escrows?escrow=e1');
  });

  it('reads the legacy socket shape', () => {
    const n = normalizeNotification({ id: 'n', title: 'Hi', body: '', status: 'read', timestamp: '2026-01-01T00:00:00Z', type: 'message' });
    expect(n).toMatchObject({ read: true, kind: 'message' });
  });

  it('drops malformed items instead of rendering Invalid Date', () => {
    expect(normalizeNotification({ id: 'n', title: 't' })).toBeNull();
    expect(normalizeNotification({ id: 1, title: 't', createdAt: 1 })).toBeNull();
    expect(normalizeNotification(null)).toBeNull();
  });
});

describe('safeHref', () => {
  it.each(['javascript:alert(1)', 'https://evil.example', '//evil.example', '/\\evil.example', 42])('blocks %s', (u) => {
    expect(safeHref(u)).toBeUndefined();
  });
  it('allows relative paths', () => {
    expect(safeHref(' /bounties/1 ')).toBe('/bounties/1');
  });
});

describe('inferKind', () => {
  it('classifies by title and body', () => {
    expect(inferKind('Your application was accepted')).toBe('application');
    expect(inferKind('Milestone disputed')).toBe('dispute');
    expect(inferKind('Welcome')).toBe('info');
  });
});

describe('list helpers', () => {
  it('normalizes a response, sorts newest first and drops junk', () => {
    const out = normalizeList({
      notifications: [
        { id: 'old', title: 'a', createdAt: '2026-01-01T00:00:00Z' },
        { id: 'bad', title: 'b' },
        { id: 'new', title: 'c', createdAt: '2026-01-03T00:00:00Z' },
      ],
    });
    expect(out.map((n) => n.id)).toEqual(['new', 'old']);
    expect(normalizeList('nope')).toEqual([]);
  });

  it('upserts by id', () => {
    const [a] = normalizeList([{ id: 'a', title: 'x', createdAt: 1, read: false }]);
    const out = upsertNotification([a], { ...a, read: true });
    expect(out).toHaveLength(1);
    expect(out[0].read).toBe(true);
  });

  it('groups by day', () => {
    const now = new Date('2026-01-10T12:00:00');
    const list = normalizeList([
      { id: 't', title: 'x', createdAt: new Date('2026-01-10T08:00:00').toISOString() },
      { id: 'y', title: 'x', createdAt: new Date('2026-01-09T08:00:00').toISOString() },
      { id: 'e', title: 'x', createdAt: new Date('2026-01-01T08:00:00').toISOString() },
    ]);
    expect(groupByDay(list, now).map(([g, items]) => [g, items.map((i) => i.id)])).toEqual([
      ['Today', ['t']],
      ['Yesterday', ['y']],
      ['Earlier', ['e']],
    ]);
  });
});

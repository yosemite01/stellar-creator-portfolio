import { describe, expect, it, vi } from 'vitest';
import {
  applyReviewResult,
  createApplicationsClient,
  sortApplications,
  type BountyApplicationView,
} from './applications-client';

function app(over: Partial<BountyApplicationView> & { id: string }, rep: number | null = null): BountyApplicationView {
  return {
    status: 'PENDING',
    proposal: 'p',
    proposedBudget: 1000,
    timeline: 14,
    createdAt: '2026-01-01T00:00:00Z',
    team: null,
    applicant: {
      id: `u-${over.id}`,
      name: over.id,
      avatar: null,
      creatorId: null,
      discipline: null,
      verificationTier: null,
      reputation: rep === null ? null : { score: rep, tier: 'trusted', completedBounties: 3, averageRating: 4.5 },
    },
    ...over,
  };
}

describe('createApplicationsClient', () => {
  it('PATCHes the action to an encoded URL', async () => {
    const f = vi.fn().mockResolvedValue(new Response('{"escrowId":"e1"}', { status: 200 }));
    await createApplicationsClient(f).review('b/1', 'a 1', 'accept');
    expect(f.mock.calls[0][0]).toBe('/api/bounties/b%2F1/applications/a%201');
    expect(f.mock.calls[0][1].method).toBe('PATCH');
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ action: 'accept' });
  });

  it('turns errors into typed errors with useful messages', async () => {
    const f403 = vi.fn().mockResolvedValue(new Response('nope', { status: 403 }));
    await expect(createApplicationsClient(f403).list('b')).rejects.toMatchObject({ status: 403, message: /bounty owner/ });
    const f409 = vi.fn().mockResolvedValue(new Response('{"error":"Application is ACCEPTED"}', { status: 409 }));
    await expect(createApplicationsClient(f409).review('b', 'a', 'reject')).rejects.toMatchObject({ message: 'Application is ACCEPTED' });
  });
});

describe('sortApplications', () => {
  const list = [
    app({ id: 'cheap', proposedBudget: 500, timeline: 30, createdAt: '2026-01-03T00:00:00Z' }, 40),
    app({ id: 'star', proposedBudget: 1500, timeline: 7, createdAt: '2026-01-01T00:00:00Z' }, 90),
    app({ id: 'done', status: 'REJECTED', proposedBudget: 100 }, 99),
    app({ id: 'new', createdAt: '2026-01-05T00:00:00Z' }),
  ];
  const ids = (s: Parameters<typeof sortApplications>[1]) => sortApplications(list, s).map((a) => a.id);

  it('keeps pending first and orders by the chosen key', () => {
    expect(ids('reputation')).toEqual(['star', 'cheap', 'new', 'done']);
    expect(ids('budget-asc')[0]).toBe('cheap');
    expect(ids('timeline')[0]).toBe('star');
    expect(ids('newest')[0]).toBe('new');
    expect(ids('budget-asc').at(-1)).toBe('done');
  });
});

describe('applyReviewResult', () => {
  it('updates the reviewed application and auto-rejected applicants', () => {
    const list = [app({ id: 'a' }), app({ id: 'b' }), app({ id: 'c', status: 'WITHDRAWN' })];
    const out = applyReviewResult(list, {
      application: { id: 'a', bountyId: 'x', applicantId: 'u-a', status: 'ACCEPTED' },
      bounty: { id: 'x', title: 't', creatorId: 'o', status: 'IN_PROGRESS' },
      escrowId: 'e1',
      autoRejectedApplicantIds: ['u-b', 'u-c'],
    });
    expect(out.map((a) => a.status)).toEqual(['ACCEPTED', 'REJECTED', 'WITHDRAWN']);
  });
});

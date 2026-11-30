import { describe, it, expect, vi, beforeEach } from 'vitest';

const { dispatchNotification } = vi.hoisted(() => ({ dispatchNotification: vi.fn() }));
vi.mock('@/server/services/notifications/dispatcher', () => ({ dispatchNotification }));

import {
  notifyApplicationReceived,
  notifyApplicationReviewed,
  notifyMilestoneEvent,
  notifyMilestoneDisputeResolved,
} from '@/server/services/event-notifications';

const recipients = () => dispatchNotification.mock.calls.map((c) => c[0].userId);

beforeEach(() => {
  dispatchNotification.mockReset().mockResolvedValue({ results: [] });
});

const escrowResult = (status = 'active') => ({
  escrow: { id: 'e1', clientId: 'client', creatorId: 'creator', bountyId: 'b1', status },
  milestones: [{ id: 'm1', title: 'Design', amount: 400, status: 'released' }],
});

describe('event notifications', () => {
  it('tells the bounty owner about a new application, in-app and push', async () => {
    await notifyApplicationReceived({ bountyId: 'b1', bountyTitle: 'Logo', ownerId: 'owner', applicationId: 'a1' });
    expect(dispatchNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner', channels: ['in_app', 'push'], bountyId: 'b1', applicationId: 'a1' }),
    );
  });

  it('notifies the winner and every auto-rejected applicant on accept', async () => {
    await notifyApplicationReviewed({
      application: { id: 'a1', applicantId: 'winner', status: 'ACCEPTED' },
      bounty: { id: 'b1', title: 'Logo', creatorId: 'owner' },
      escrowId: 'e1',
      autoRejectedApplicantIds: ['x', 'y'],
    });
    expect(recipients()).toEqual(['winner', 'x', 'y']);
    expect(dispatchNotification.mock.calls[0][0].actionUrl).toContain('e1');
  });

  it('tells the owner when an applicant withdraws', async () => {
    await notifyApplicationReviewed({
      application: { id: 'a1', applicantId: 'app', status: 'WITHDRAWN' },
      bounty: { id: 'b1', title: 'Logo', creatorId: 'owner' },
      escrowId: null,
      autoRejectedApplicantIds: [],
    });
    expect(recipients()).toEqual(['owner']);
  });

  it('routes milestone events to the right party', async () => {
    await notifyMilestoneEvent('submitted', escrowResult(), 'm1');
    await notifyMilestoneEvent('released', escrowResult('released'), 'm1');
    await notifyMilestoneEvent('disputed', escrowResult(), 'm1', 'creator');
    await notifyMilestoneEvent('disputed', escrowResult(), 'm1', 'client');
    expect(recipients()).toEqual(['client', 'creator', 'client', 'creator']);
    expect(dispatchNotification.mock.calls[1][0].body).toContain('fully paid');
    expect(await notifyMilestoneEvent('released', escrowResult(), 'missing')).toBe(0);
  });

  it('notifies both sides of a resolution and never throws', async () => {
    dispatchNotification.mockRejectedValueOnce(new Error('db down'));
    const sent = await notifyMilestoneDisputeResolved({
      escrowId: 'e1', clientId: 'client', creatorId: 'creator', creatorAmount: 250, clientAmount: 150,
    });
    expect(sent).toBe(1);
    expect(recipients()).toEqual(['creator', 'client']);
  });
});

/**
 * Marketplace event notifications.
 *
 * Turns application, milestone and dispute events into in-app + Web Push
 * notifications through the unified dispatcher (which honours each user's
 * preferences and quiet hours). Every function is fire-and-forget: it never
 * throws, so a notification failure can never fail the request that
 * triggered it.
 */
import { dispatchNotification, type DispatchNotificationRequest } from '@/server/services/notifications/dispatcher';

type Notice = Omit<DispatchNotificationRequest, 'channels'>;

const CHANNELS: DispatchNotificationRequest['channels'] = ['in_app', 'push'];

function clip(text: string | null | undefined, max = 80) {
  const value = text ?? '';
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Callers fire these with `void`, so a rejection would be unhandled (and can
 * crash the process). Building the notice can throw on unexpected input, not
 * just dispatching it, so the whole call is guarded.
 */
function neverThrows<A extends unknown[]>(name: string, fn: (...args: A) => Promise<number>) {
  return async (...args: A): Promise<number> => {
    try {
      return await fn(...args);
    } catch (err) {
      console.warn(`[event-notifications] ${name} failed:`, (err as Error).message);
      return 0;
    }
  };
}

async function send(notices: Notice[]): Promise<number> {
  let sent = 0;
  for (const n of notices) {
    try {
      await dispatchNotification({ ...n, channels: CHANNELS });
      sent += 1;
    } catch (err) {
      console.warn('[event-notifications] dispatch failed:', (err as Error).message);
    }
  }
  return sent;
}

async function notifyApplicationReceivedUnsafe(input: {
  bountyId: string;
  bountyTitle: string;
  ownerId: string;
  applicationId: string;
  applicantName?: string | null;
}) {
  return send([
    {
      userId: input.ownerId,
      title: 'New application',
      body: `${input.applicantName ?? 'A creator'} applied to "${clip(input.bountyTitle)}".`,
      category: 'application',
      bountyId: input.bountyId,
      applicationId: input.applicationId,
      actionUrl: `/bounties/${input.bountyId}`,
    },
  ]);
}

async function notifyApplicationReviewedUnsafe(outcome: {
  application: { id: string; applicantId: string; status: string };
  bounty: { id: string; title: string; creatorId: string };
  escrowId: string | null;
  autoRejectedApplicantIds: string[];
}) {
  const { application, bounty } = outcome;
  const title = clip(bounty.title);
  const notices: Notice[] = [];
  if (application.status === 'ACCEPTED') {
    notices.push({
      userId: application.applicantId,
      title: 'Application accepted',
      body: `You were selected for "${title}". An escrow has been opened for the work.`,
      category: 'application',
      priority: 'high',
      bountyId: bounty.id,
      applicationId: application.id,
      actionUrl: outcome.escrowId ? `/dashboard/escrows?escrow=${outcome.escrowId}` : `/bounties/${bounty.id}`,
    });
  } else if (application.status === 'REJECTED') {
    notices.push({
      userId: application.applicantId,
      title: 'Application not selected',
      body: `Your application to "${title}" was not selected.`,
      category: 'application',
      bountyId: bounty.id,
      applicationId: application.id,
      actionUrl: `/bounties/${bounty.id}`,
    });
  } else if (application.status === 'WITHDRAWN') {
    notices.push({
      userId: bounty.creatorId,
      title: 'Application withdrawn',
      body: `An applicant withdrew from "${title}".`,
      category: 'application',
      bountyId: bounty.id,
      applicationId: application.id,
      actionUrl: `/bounties/${bounty.id}`,
    });
  }
  for (const userId of outcome.autoRejectedApplicantIds) {
    notices.push({
      userId,
      title: 'Bounty filled',
      body: `"${title}" was awarded to another creator.`,
      category: 'application',
      bountyId: bounty.id,
      actionUrl: `/bounties/${bounty.id}`,
    });
  }
  return send(notices);
}

interface MilestoneResultLike {
  escrow: { id: string; clientId: string; creatorId: string; bountyId?: string | null; status: string };
  milestones: Array<{ id: string; title: string; amount: number; status: string }>;
  dispute?: { id: string } | null;
}

async function notifyMilestoneEventUnsafe(
  event: 'submitted' | 'released' | 'disputed',
  result: MilestoneResultLike,
  milestoneId: string,
  actorId?: string,
) {
  const m = result.milestones.find((x) => x.id === milestoneId);
  if (!m) return 0;
  const { escrow } = result;
  const url = `/dashboard/escrows?escrow=${escrow.id}`;
  const base = { category: 'bounty' as const, bountyId: escrow.bountyId ?? undefined, actionUrl: url };
  const name = `"${clip(m.title, 60)}"`;
  const notices: Notice[] = [];

  if (event === 'submitted') {
    notices.push({ ...base, userId: escrow.clientId, title: 'Milestone ready for review', body: `${name} was submitted. Review and release the funds when satisfied.` });
  } else if (event === 'released') {
    notices.push({
      ...base,
      userId: escrow.creatorId,
      priority: 'high',
      title: 'Payment released',
      body: `${m.amount} was released to you for ${name}.${escrow.status === 'released' ? ' The escrow is now fully paid.' : ''}`,
    });
  } else {
    const counterparty = actorId === escrow.clientId ? escrow.creatorId : escrow.clientId;
    notices.push({
      ...base,
      userId: counterparty,
      priority: 'high',
      title: 'Milestone disputed',
      body: `${name} was disputed. Add your evidence within 7 days.`,
      actionUrl: url,
    });
  }
  return send(notices);
}

async function notifyMilestoneDisputeResolvedUnsafe(input: {
  escrowId: string;
  clientId: string;
  creatorId: string;
  creatorAmount: number;
  clientAmount: number;
}) {
  const url = `/dashboard/escrows?escrow=${input.escrowId}`;
  return send([
    {
      userId: input.creatorId,
      title: 'Dispute resolved',
      body: `The dispute was resolved: ${input.creatorAmount} released to you.`,
      category: 'bounty',
      actionUrl: url,
    },
    {
      userId: input.clientId,
      title: 'Dispute resolved',
      body: `The dispute was resolved: ${input.clientAmount} refunded to you.`,
      category: 'bounty',
      actionUrl: url,
    },
  ]);
}

export const notifyApplicationReceived = neverThrows('notifyApplicationReceived', notifyApplicationReceivedUnsafe);
export const notifyApplicationReviewed = neverThrows('notifyApplicationReviewed', notifyApplicationReviewedUnsafe);
export const notifyMilestoneEvent = neverThrows('notifyMilestoneEvent', notifyMilestoneEventUnsafe);
export const notifyMilestoneDisputeResolved = neverThrows('notifyMilestoneDisputeResolved', notifyMilestoneDisputeResolvedUnsafe);

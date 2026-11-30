/**
 * Reviewing bounty applications: the bounty owner accepts or rejects,
 * the applicant can withdraw.
 *
 * Accepting is the hand-off into paid work, done in one transaction:
 *  - the application goes PENDING -> ACCEPTED (status-guarded),
 *  - the bounty goes OPEN -> IN_PROGRESS (guarded by its optimistic
 *    `version`, so two accepts on one bounty cannot both win),
 *  - every other pending application is rejected,
 *  - an escrow (client = owner, creator = applicant, amount = the accepted
 *    proposal) is opened with a single "Full delivery" milestone, which the
 *    client can re-plan before work is submitted.
 */
import type { PrismaClient } from '@/lib/generated/prisma/client';
import { z } from 'zod';
import { HttpError } from '@/server/api/http';
import type { Actor } from '@/server/services/escrow-milestones';

type Db = PrismaClient;

export const reviewApplicationSchema = z
  .object({ action: z.enum(['accept', 'reject', 'withdraw']) })
  .strict();
export type ReviewAction = z.infer<typeof reviewApplicationSchema>['action'];

export interface ReviewOutcome {
  application: { id: string; bountyId: string; applicantId: string; status: string };
  bounty: { id: string; title: string; creatorId: string; status: string };
  escrowId: string | null;
  /** Applicants whose pending applications were rejected by an accept. */
  autoRejectedApplicantIds: string[];
}

export async function listApplicationsForBounty(db: Db, bountyId: string, actor: Actor) {
  const bounty = await db.bounty.findUnique({
    where: { id: bountyId },
    select: { id: true, creatorId: true },
  });
  if (!bounty) throw new HttpError(404, 'Bounty not found');
  if (bounty.creatorId !== actor.id && actor.role !== 'ADMIN') {
    throw new HttpError(403, 'Only the bounty owner can view its applications');
  }
  const rows = await db.bountyApplication.findMany({
    where: { bountyId },
    orderBy: { createdAt: 'asc' },
    include: {
      team: { select: { id: true, name: true } },
      applicant: {
        select: {
          id: true,
          name: true,
          image: true,
          creatorProfile: {
            select: { id: true, displayName: true, avatar: true, discipline: true, verificationTier: true },
          },
          reputation: { select: { score: true, tier: true, completedBounties: true, averageRating: true } },
        },
      },
    },
  });
  return rows.map((a) => ({
    id: a.id,
    status: a.status,
    proposal: a.proposal,
    proposedBudget: a.proposedBudget,
    timeline: a.timeline,
    createdAt: a.createdAt,
    team: a.team,
    applicant: {
      id: a.applicant.id,
      name: a.applicant.creatorProfile?.displayName ?? a.applicant.name,
      avatar: a.applicant.creatorProfile?.avatar ?? a.applicant.image,
      creatorId: a.applicant.creatorProfile?.id ?? null,
      discipline: a.applicant.creatorProfile?.discipline ?? null,
      verificationTier: a.applicant.creatorProfile?.verificationTier ?? null,
      reputation: a.applicant.reputation,
    },
  }));
}

export async function reviewApplication(
  db: Db,
  bountyId: string,
  applicationId: string,
  actor: Actor,
  action: ReviewAction,
): Promise<ReviewOutcome> {
  return db.$transaction(async (tx) => {
    const app = await tx.bountyApplication.findFirst({
      where: { id: applicationId, bountyId },
      include: { bounty: { select: { id: true, title: true, creatorId: true, status: true, version: true } } },
    });
    if (!app) throw new HttpError(404, 'Application not found');
    const { bounty } = app;

    if (action === 'withdraw') {
      if (app.applicantId !== actor.id) throw new HttpError(403, 'Only the applicant can withdraw');
    } else if (bounty.creatorId !== actor.id) {
      throw new HttpError(403, 'Only the bounty owner can review applications');
    }

    const next = action === 'accept' ? 'ACCEPTED' : action === 'reject' ? 'REJECTED' : 'WITHDRAWN';
    const moved = await tx.bountyApplication.updateMany({
      where: { id: applicationId, status: 'PENDING' },
      data: { status: next },
    });
    if (moved.count !== 1) throw new HttpError(409, `Application is ${app.status.toLowerCase()}`);

    let escrowId: string | null = null;
    let autoRejectedApplicantIds: string[] = [];
    let bountyStatus: string = bounty.status;

    if (action === 'accept') {
      const claimed = await tx.bounty.updateMany({
        where: { id: bountyId, status: 'OPEN', version: bounty.version },
        data: { status: 'IN_PROGRESS', version: { increment: 1 } },
      });
      if (claimed.count !== 1) throw new HttpError(409, 'Bounty is no longer open');
      bountyStatus = 'IN_PROGRESS';

      const others = await tx.bountyApplication.findMany({
        where: { bountyId, status: 'PENDING', id: { not: applicationId } },
        select: { id: true, applicantId: true },
      });
      if (others.length) {
        await tx.bountyApplication.updateMany({
          where: { id: { in: others.map((o) => o.id) }, status: 'PENDING' },
          data: { status: 'REJECTED' },
        });
      }
      autoRejectedApplicantIds = others.map((o) => o.applicantId);

      const escrow = await tx.escrow.create({
        data: {
          bountyId,
          clientId: bounty.creatorId,
          creatorId: app.applicantId,
          amount: app.proposedBudget,
          milestones: {
            create: [{ position: 0, title: 'Full delivery', amount: app.proposedBudget }],
          },
        },
        select: { id: true },
      });
      escrowId = escrow.id;
    }

    return {
      application: { id: app.id, bountyId, applicantId: app.applicantId, status: next },
      bounty: { id: bounty.id, title: bounty.title, creatorId: bounty.creatorId, status: bountyStatus },
      escrowId,
      autoRejectedApplicantIds,
    };
  });
}

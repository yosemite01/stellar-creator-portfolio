/**
 * Escrow milestones: partial releases and per-milestone disputes.
 *
 * An escrow (client -> creator) can be split into an ordered plan of
 * milestones whose amounts sum exactly to the escrow amount, mirroring the
 * on-chain rule in contracts/escrow (#1712). Each milestone then moves on
 * its own:
 *
 *   pending --submit (creator)--> submitted --release (client)--> released
 *      \________________ dispute (either party) ________________/
 *                                   |
 *                   resolve (admin) v
 *                       released | refunded | split
 *
 * Every money movement happens inside one transaction guarded by a
 * conditional update on the milestone's status, so concurrent or replayed
 * requests can never pay a milestone twice. The database also carries
 * CHECK constraints that bound payouts by the amounts held.
 */

import type { Prisma, PrismaClient } from '@/lib/generated/prisma/client';
import { z } from 'zod';
import { HttpError } from '@/server/api/http';

export class MilestoneError extends HttpError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = 'MilestoneError';
  }
}

export interface Actor {
  id: string;
  role?: string | null;
}

export const MAX_MILESTONES = 20;
/** Days the parties have to submit evidence before an admin decides. */
export const MILESTONE_DISPUTE_WINDOW_DAYS = 7;

export const milestonePlanSchema = z
  .object({
    milestones: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(200),
            description: z.string().trim().max(2000).optional(),
            amount: z.number().int().positive(),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_MILESTONES),
  })
  .strict();
export type MilestonePlanInput = z.infer<typeof milestonePlanSchema>;

export const submitMilestoneSchema = z
  .object({ note: z.string().trim().max(2000).optional() })
  .strict();

export const disputeMilestoneSchema = z
  .object({ reason: z.string().trim().min(10).max(2000) })
  .strict();

export type MilestoneResolution =
  | { outcome: 'release' }
  | { outcome: 'refund' }
  | { outcome: 'split'; creatorAmount: number };

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

const TERMINAL = new Set(['released', 'refunded', 'split']);

/**
 * Declarative state machine for milestone transitions. Kept as data so the
 * authorization and transition rules can be table-tested and audited in one
 * place. `actors` lists which party roles may trigger each transition.
 */
export type MilestoneStatus =
  | 'pending'
  | 'submitted'
  | 'disputed'
  | 'released'
  | 'refunded'
  | 'split';

export type MilestoneAction = 'submit' | 'release' | 'dispute' | 'resolve';

export interface MilestoneTransition {
  from: MilestoneStatus;
  action: MilestoneAction;
  to: MilestoneStatus;
  actors: ReadonlyArray<'client' | 'creator' | 'admin'>;
}

export const MILESTONE_TRANSITIONS: ReadonlyArray<MilestoneTransition> = [
  { from: 'pending', action: 'submit', to: 'submitted', actors: ['creator'] },
  { from: 'pending', action: 'dispute', to: 'disputed', actors: ['client', 'creator'] },
  { from: 'submitted', action: 'release', to: 'released', actors: ['client'] },
  { from: 'submitted', action: 'dispute', to: 'disputed', actors: ['client', 'creator'] },
  { from: 'disputed', action: 'resolve', to: 'released', actors: ['admin'] },
  { from: 'disputed', action: 'resolve', to: 'refunded', actors: ['admin'] },
  { from: 'disputed', action: 'resolve', to: 'split', actors: ['admin'] },
];

/**
 * Pure predicate: may `actor` perform `action` on a milestone currently in
 * `from`? Used by the service guards and by the state-machine tests.
 */
export function canTransition(
  from: MilestoneStatus,
  action: MilestoneAction,
  actor: Actor,
  escrow: { clientId: string; creatorId: string },
): boolean {
  const role = actor.role === 'ADMIN'
    ? 'admin'
    : escrow.clientId === actor.id
      ? 'client'
      : escrow.creatorId === actor.id
        ? 'creator'
        : null;
  if (!role) return false;
  return MILESTONE_TRANSITIONS.some(
    (t) => t.from === from && t.action === action && t.actors.includes(role),
  );
}

function isAdmin(actor: Actor) {
  return actor.role === 'ADMIN';
}

async function loadEscrowForActor(db: Db | Tx, escrowId: string, actor: Actor) {
  const escrow = await db.escrow.findUnique({
    where: { id: escrowId },
    include: { milestones: { orderBy: { position: 'asc' } } },
  });
  if (!escrow) throw new MilestoneError(404, 'Escrow not found');
  const isParty = escrow.clientId === actor.id || escrow.creatorId === actor.id;
  if (!isParty && !isAdmin(actor)) {
    throw new MilestoneError(403, 'You are not a party to this escrow');
  }
  return escrow;
}

/** Escrow summary with its milestone plan, for a party or an admin. */
export async function getEscrowMilestones(db: Db, escrowId: string, actor: Actor) {
  const escrow = await loadEscrowForActor(db, escrowId, actor);
  return summarize(escrow);
}

function summarize(
  escrow: Awaited<ReturnType<typeof loadEscrowForActor>>,
) {
  const held = escrow.amount - escrow.releasedAmount - escrow.refundedAmount;
  return {
    escrow: {
      id: escrow.id,
      bountyId: escrow.bountyId,
      clientId: escrow.clientId,
      creatorId: escrow.creatorId,
      amount: escrow.amount,
      releasedAmount: escrow.releasedAmount,
      refundedAmount: escrow.refundedAmount,
      heldAmount: held,
      status: escrow.status,
    },
    milestones: escrow.milestones.map((m) => ({
      id: m.id,
      position: m.position,
      title: m.title,
      description: m.description,
      amount: m.amount,
      status: m.status,
      submissionNote: m.submissionNote,
      submittedAt: m.submittedAt,
      releasedAt: m.releasedAt,
      releasedAmount: m.releasedAmount,
      refundedAmount: m.refundedAmount,
    })),
  };
}

/**
 * Replace the milestone plan. Only the client may do this, only while the
 * escrow is active and before any milestone has moved past `pending`.
 */
export async function setMilestonePlan(
  db: Db,
  escrowId: string,
  actor: Actor,
  input: MilestonePlanInput,
) {
  return db.$transaction(async (tx) => {
    const escrow = await loadEscrowForActor(tx, escrowId, actor);
    if (escrow.clientId !== actor.id) {
      throw new MilestoneError(403, 'Only the client can define milestones');
    }
    if (escrow.status !== 'active') {
      throw new MilestoneError(409, `Escrow is ${escrow.status}`);
    }
    if (escrow.milestones.some((m) => m.status !== 'pending')) {
      throw new MilestoneError(409, 'Milestones are locked once work has been submitted');
    }
    const total = input.milestones.reduce((sum, m) => sum + m.amount, 0);
    if (total !== escrow.amount) {
      throw new MilestoneError(
        400,
        `Milestone amounts must sum to the escrow amount (${escrow.amount}), got ${total}`,
      );
    }
    // Bump the escrow version so a concurrent plan edit or payout fails.
    const bumped = await tx.escrow.updateMany({
      where: { id: escrowId, version: escrow.version, status: 'active' },
      data: { version: { increment: 1 } },
    });
    if (bumped.count !== 1) throw new MilestoneError(409, 'Escrow changed, retry');

    await tx.escrowMilestone.deleteMany({ where: { escrowId } });
    await tx.escrowMilestone.createMany({
      data: input.milestones.map((m, position) => ({
        escrowId,
        position,
        title: m.title,
        description: m.description ?? null,
        amount: m.amount,
      })),
    });
    return summarize(await loadEscrowForActor(tx, escrowId, actor));
  });
}

async function loadMilestone(tx: Tx, escrowId: string, milestoneId: string, actor: Actor) {
  const escrow = await loadEscrowForActor(tx, escrowId, actor);
  const milestone = escrow.milestones.find((m) => m.id === milestoneId);
  if (!milestone) throw new MilestoneError(404, 'Milestone not found');
  return { escrow, milestone };
}

/** Creator marks a milestone as delivered. */
export async function submitMilestone(
  db: Db,
  escrowId: string,
  milestoneId: string,
  actor: Actor,
  note?: string,
) {
  return db.$transaction(async (tx) => {
    const { escrow } = await loadMilestone(tx, escrowId, milestoneId, actor);
    if (escrow.creatorId !== actor.id) {
      throw new MilestoneError(403, 'Only the creator can submit a milestone');
    }
    if (escrow.status !== 'active') throw new MilestoneError(409, `Escrow is ${escrow.status}`);
    const res = await tx.escrowMilestone.updateMany({
      where: { id: milestoneId, escrowId, status: 'pending' },
      data: { status: 'submitted', submittedAt: new Date(), submissionNote: note ?? null },
    });
    if (res.count !== 1) throw new MilestoneError(409, 'Milestone is not pending');
    return summarize(await loadEscrowForActor(tx, escrowId, actor));
  });
}

async function credit(tx: Tx, userId: string, amount: number, escrowId: string, type: string) {
  if (amount <= 0) return;
  await tx.balance.upsert({
    where: { userId },
    update: { available: { increment: amount } },
    create: { userId, available: amount, locked: 0 },
  });
  await tx.transaction.create({
    data: { userId, escrowId, type, amount, status: 'completed' },
  });
}

/**
 * Pay `toCreator` / `toClient` out of a milestone that the caller has
 * already moved (with a status guard) to its terminal status, then close
 * the escrow if nothing is left in it.
 */
async function settle(
  tx: Tx,
  escrow: { id: string; clientId: string; creatorId: string; amount: number },
  milestoneId: string,
  toCreator: number,
  toClient: number,
) {
  await tx.escrowMilestone.update({
    where: { id: milestoneId },
    data: { releasedAmount: toCreator, refundedAmount: toClient },
  });
  await credit(tx, escrow.creatorId, toCreator, escrow.id, 'escrow_milestone_release');
  await credit(tx, escrow.clientId, toClient, escrow.id, 'escrow_milestone_refund');
  const remaining = await tx.escrowMilestone.count({
    where: { escrowId: escrow.id, status: { notIn: Array.from(TERMINAL) } },
  });
  if (remaining === 0) {
    await tx.escrow.update({
      where: { id: escrow.id },
      data: { status: 'completed' },
    });
  }
}

/**
 * Client releases a submitted milestone. The conditional update on
 * `status: 'submitted'` guarantees a concurrent release or dispute can
 * never both succeed, and a replayed release can never pay twice.
 */
export async function releaseMilestone(
  db: Db,
  escrowId: string,
  milestoneId: string,
  actor: Actor,
) {
  return db.$transaction(async (tx) => {
    const { escrow, milestone } = await loadMilestone(tx, escrowId, milestoneId, actor);
    if (escrow.clientId !== actor.id) {
      throw new MilestoneError(403, 'Only the client can release a milestone');
    }
    if (escrow.status !== 'active') throw new MilestoneError(409, `Escrow is ${escrow.status}`);
    const res = await tx.escrowMilestone.updateMany({
      where: { id: milestoneId, escrowId, status: 'submitted' },
      data: { status: 'released', releasedAt: new Date() },
    });
    if (res.count !== 1) throw new MilestoneError(409, 'Milestone is not submitted');
    await settle(tx, escrow, milestoneId, milestone.amount, 0);
    return summarize(await loadEscrowForActor(tx, escrowId, actor));
  });
}

/**
 * Either party may open a dispute on a pending or submitted milestone. The
 * conditional update on the current status prevents a concurrent release
 * from racing the dispute into an inconsistent state.
 */
export async function disputeMilestone(
  db: Db,
  escrowId: string,
  milestoneId: string,
  actor: Actor,
  reason: string,
) {
  return db.$transaction(async (tx) => {
    const { escrow } = await loadMilestone(tx, escrowId, milestoneId, actor);
    if (escrow.clientId !== actor.id && escrow.creatorId !== actor.id) {
      throw new MilestoneError(403, 'Only a party to the escrow can dispute a milestone');
    }
    if (escrow.status !== 'active') throw new MilestoneError(409, `Escrow is ${escrow.status}`);
    const res = await tx.escrowMilestone.updateMany({
      where: { id: milestoneId, escrowId, status: { in: ['pending', 'submitted'] } },
      data: { status: 'disputed', submissionNote: reason },
    });
    if (res.count !== 1) throw new MilestoneError(409, 'Milestone cannot be disputed');
    return summarize(await loadEscrowForActor(tx, escrowId, actor));
  });
}

/**
 * Admin resolves a disputed milestone. The conditional update on
 * `status: 'disputed'` ensures only one resolution can ever settle funds.
 */
export async function resolveMilestoneDispute(
  db: Db,
  escrowId: string,
  milestoneId: string,
  actor: Actor,
  resolution: MilestoneResolution,
) {
  return db.$transaction(async (tx) => {
    const { escrow, milestone } = await loadMilestone(tx, escrowId, milestoneId, actor);
    if (!isAdmin(actor)) {
      throw new MilestoneError(403, 'Only an admin can resolve a dispute');
    }
    let toCreator = 0;
    let toClient = 0;
    let status: MilestoneStatus;
    if (resolution.outcome === 'release') {
      toCreator = milestone.amount;
      status = 'released';
    } else if (resolution.outcome === 'refund') {
      toClient = milestone.amount;
      status = 'refunded';
    } else {
      if (resolution.creatorAmount < 0 || resolution.creatorAmount > milestone.amount) {
        throw new MilestoneError(400, 'Split amount is out of range');
      }
      toCreator = resolution.creatorAmount;
      toClient = milestone.amount - resolution.creatorAmount;
      status = 'split';
    }
    const res = await tx.escrowMilestone.updateMany({
      where: { id: milestoneId, escrowId, status: 'disputed' },
      data: { status, releasedAt: new Date() },
    });
    if (res.count !== 1) throw new MilestoneError(409, 'Milestone is not disputed');
    await settle(tx, escrow, milestoneId, toCreator, toClient);
    return summarize(await loadEscrowForActor(tx, escrowId, actor));
  });
}

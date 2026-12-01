/**
 * Browser client for the escrow milestone API (see NOTES / app/api/escrows).
 *
 *   GET  /api/escrows?limit=50
 *   GET  /api/escrows/:id/milestones
 *   PUT  /api/escrows/:id/milestones               { milestones }   (client, while all pending)
 *   POST /api/escrows/:id/milestones/:mid/submit   { note? }        (creator)
 *   POST /api/escrows/:id/milestones/:mid/release                   (client)
 *   POST /api/escrows/:id/milestones/:mid/dispute  { reason }       (either party)
 *
 * Plus pure helpers the tracker UI uses to summarise funds and decide which
 * actions to offer. The server is the authority; these only shape the UI.
 */

export type EscrowRole = 'client' | 'creator';

export type MilestoneStatus = 'pending' | 'submitted' | 'released' | 'disputed' | 'refunded' | 'split';

export interface EscrowSummary {
  id: string;
  bountyId: string;
  clientId: string;
  creatorId: string;
  amount: number;
  releasedAmount: number;
  refundedAmount: number;
  heldAmount: number;
  status: string;
}

export interface EscrowMilestone {
  id: string;
  position: number;
  title: string;
  description: string | null;
  amount: number;
  status: MilestoneStatus;
  submissionNote: string | null;
  submittedAt: string | null;
  releasedAt: string | null;
  releasedAmount: number | null;
  refundedAmount: number | null;
}

export interface EscrowWithMilestones {
  escrow: EscrowSummary;
  milestones: EscrowMilestone[];
}

export interface EscrowListItem extends EscrowWithMilestones {
  role: EscrowRole;
}

export class EscrowApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'EscrowApiError';
  }
}

export const DISPUTE_REASON_MIN = 10;
export const DISPUTE_REASON_MAX = 2000;
export const SUBMIT_NOTE_MAX = 2000;

type Fetch = typeof fetch;

async function request<T>(fetchImpl: Fetch, url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      credentials: 'same-origin',
      ...init,
      headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
    });
  } catch {
    throw new EscrowApiError('Network error. Check your connection and try again.', 0);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Non-JSON (e.g. an HTML 404 when the endpoint isn't deployed yet).
  }
  if (!res.ok) {
    const msg =
      body && typeof body === 'object' && 'error' in body && typeof (body as { error: unknown }).error === 'string'
        ? (body as { error: string }).error
        : defaultMessage(res.status);
    throw new EscrowApiError(msg, res.status);
  }
  return body as T;
}

function defaultMessage(status: number): string {
  switch (status) {
    case 401:
      return 'Sign in to manage escrow milestones.';
    case 403:
      return "You're not a party to this escrow.";
    case 404:
      return 'Escrow not found.';
    case 409:
      return 'This milestone changed state. Refresh and try again.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

const enc = encodeURIComponent;

export function createEscrowClient(fetchImpl: Fetch = (...a) => fetch(...a)) {
  return {
    list: (limit = 50) =>
      request<{ escrows: EscrowListItem[] }>(fetchImpl, `/api/escrows?limit=${Math.min(Math.max(1, limit), 100)}`),
    get: (escrowId: string) =>
      request<EscrowWithMilestones>(fetchImpl, `/api/escrows/${enc(escrowId)}/milestones`),
    plan: (escrowId: string, milestones: PlanItem[]) =>
      request<EscrowWithMilestones>(fetchImpl, `/api/escrows/${enc(escrowId)}/milestones`, {
        method: 'PUT',
        body: JSON.stringify({
          milestones: milestones.map((m) => ({
            title: m.title.trim(),
            ...(m.description?.trim() ? { description: m.description.trim() } : {}),
            amount: m.amount,
          })),
        }),
      }),
    submit: (escrowId: string, milestoneId: string, note?: string) =>
      request<EscrowWithMilestones>(fetchImpl, `/api/escrows/${enc(escrowId)}/milestones/${enc(milestoneId)}/submit`, {
        method: 'POST',
        body: JSON.stringify(note?.trim() ? { note: note.trim().slice(0, SUBMIT_NOTE_MAX) } : {}),
      }),
    release: (escrowId: string, milestoneId: string) =>
      request<EscrowWithMilestones>(fetchImpl, `/api/escrows/${enc(escrowId)}/milestones/${enc(milestoneId)}/release`, {
        method: 'POST',
      }),
    dispute: (escrowId: string, milestoneId: string, reason: string) =>
      request<EscrowWithMilestones & { dispute: unknown }>(
        fetchImpl,
        `/api/escrows/${enc(escrowId)}/milestones/${enc(milestoneId)}/dispute`,
        { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) },
      ),
  };
}

export type EscrowClient = ReturnType<typeof createEscrowClient>;

export interface PlanItem {
  title: string;
  description?: string;
  amount: number;
}

export const PLAN_MAX_ITEMS = 20;
export const PLAN_TITLE_MAX = 200;
export const PLAN_DESCRIPTION_MAX = 2000;

export interface PlanCheck {
  /** Sum of the amounts entered so far. */
  allocated: number;
  /** escrow total minus allocated; negative when over-allocated. */
  remaining: number;
  /** Per-row errors, by index. */
  rowErrors: Record<number, string>;
  /** Plan-level error (count, total). */
  error: string | null;
  valid: boolean;
}

/** Validate a milestone plan exactly as PUT /api/escrows/:id/milestones does. */
export function checkPlan(items: PlanItem[], total: number): PlanCheck {
  const rowErrors: Record<number, string> = {};
  items.forEach((m, i) => {
    const title = m.title.trim();
    if (!title) rowErrors[i] = 'Give this milestone a title.';
    else if (title.length > PLAN_TITLE_MAX) rowErrors[i] = `Title must be ${PLAN_TITLE_MAX} characters or fewer.`;
    else if ((m.description?.trim().length ?? 0) > PLAN_DESCRIPTION_MAX) rowErrors[i] = 'Description is too long.';
    else if (!Number.isInteger(m.amount) || m.amount <= 0) rowErrors[i] = 'Amount must be a whole number above 0.';
  });
  const allocated = items.reduce((s, m) => s + (Number.isFinite(m.amount) ? m.amount : 0), 0);
  const remaining = total - allocated;
  let error: string | null = null;
  if (items.length === 0) error = 'Add at least one milestone.';
  else if (items.length > PLAN_MAX_ITEMS) error = `Use at most ${PLAN_MAX_ITEMS} milestones.`;
  else if (remaining !== 0) {
    error = remaining > 0 ? `Allocate the remaining ${remaining}.` : `Over-allocated by ${-remaining}.`;
  }
  return { allocated, remaining, rowErrors, error, valid: !error && Object.keys(rowErrors).length === 0 };
}

/** Split `total` into `n` whole-number parts, putting any remainder on the last one. */
export function splitEvenly(total: number, n: number): number[] {
  if (n <= 0 || total <= 0) return [];
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? total - base * (n - 1) : base));
}

/** The client may (re)plan only while the escrow is active and nothing has started. */
export function canPlan(data: EscrowWithMilestones, role: EscrowRole): boolean {
  return role === 'client' && data.escrow.status === 'active' && data.milestones.every((m) => m.status === 'pending');
}

/** Validate a dispute reason the same way the API does. Returns an error or null. */
export function validateDisputeReason(reason: string): string | null {
  const len = reason.trim().length;
  if (len < DISPUTE_REASON_MIN) return `Describe the problem in at least ${DISPUTE_REASON_MIN} characters.`;
  if (len > DISPUTE_REASON_MAX) return `Keep it under ${DISPUTE_REASON_MAX} characters.`;
  return null;
}

export interface MilestoneTotals {
  total: number;
  released: number;
  refunded: number;
  inReview: number;
  disputed: number;
  pending: number;
  /** 0..100, share of the escrow paid out to the creator. */
  percentReleased: number;
  settledCount: number;
  nextMilestone: EscrowMilestone | null;
}

const SETTLED: MilestoneStatus[] = ['released', 'refunded', 'split'];

export function summarizeMilestones(milestones: EscrowMilestone[], escrowAmount?: number): MilestoneTotals {
  const sorted = [...milestones].sort((a, b) => a.position - b.position);
  const t: MilestoneTotals = {
    total: escrowAmount ?? sorted.reduce((s, m) => s + m.amount, 0),
    released: 0,
    refunded: 0,
    inReview: 0,
    disputed: 0,
    pending: 0,
    percentReleased: 0,
    settledCount: 0,
    nextMilestone: null,
  };
  for (const m of sorted) {
    switch (m.status) {
      case 'released':
        t.released += m.releasedAmount ?? m.amount;
        break;
      case 'refunded':
        t.refunded += m.refundedAmount ?? m.amount;
        break;
      case 'split':
        t.released += m.releasedAmount ?? 0;
        t.refunded += m.refundedAmount ?? 0;
        break;
      case 'submitted':
        t.inReview += m.amount;
        break;
      case 'disputed':
        t.disputed += m.amount;
        break;
      default:
        t.pending += m.amount;
    }
    if (SETTLED.includes(m.status)) t.settledCount += 1;
    else if (!t.nextMilestone) t.nextMilestone = m;
  }
  t.percentReleased = t.total > 0 ? Math.round((t.released / t.total) * 100) : 0;
  return t;
}

export type MilestoneAction = 'submit' | 'release' | 'dispute';

/**
 * Which actions a party may take on a milestone, mirroring the API's rules
 * (server/services/escrow-milestones.ts): nothing unless the escrow is
 * active; creator submits a pending milestone; client releases a pending or
 * submitted one; either party disputes a pending or submitted one.
 */
export function allowedActions(m: EscrowMilestone, role: EscrowRole, escrowStatus = 'active'): MilestoneAction[] {
  if (escrowStatus !== 'active') return [];
  if (m.status !== 'pending' && m.status !== 'submitted') return [];
  const actions: MilestoneAction[] = [];
  if (role === 'creator' && m.status === 'pending') actions.push('submit');
  if (role === 'client') actions.push('release');
  actions.push('dispute');
  return actions;
}

/** Map the static seed milestone statuses onto API statuses, for previews. */
export function fromSeedStatus(s: 'pending' | 'in-review' | 'accepted' | 'released' | 'rejected'): MilestoneStatus {
  switch (s) {
    case 'in-review':
      return 'submitted';
    case 'accepted':
    case 'released':
      return 'released';
    default:
      return 'pending';
  }
}

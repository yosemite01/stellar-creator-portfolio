/**
 * Client for bounty application review (see NOTES):
 *   GET   /api/bounties/:id/applications                    (owner or admin)
 *   PATCH /api/bounties/:id/applications/:applicationId     { action }
 * Accepting opens an escrow for the proposed budget and auto-rejects the
 * other pending applications.
 */

export type ApplicationStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN';
export type ApplicationAction = 'accept' | 'reject' | 'withdraw';

export interface ApplicantReputation {
  score: number;
  tier: string;
  completedBounties: number;
  averageRating: number | null;
}

export interface BountyApplicationView {
  id: string;
  status: ApplicationStatus | string;
  proposal: string;
  proposedBudget: number;
  timeline: number;
  createdAt: string;
  team: { id: string; name: string } | null;
  applicant: {
    id: string;
    name: string | null;
    avatar: string | null;
    creatorId: string | null;
    discipline: string | null;
    verificationTier: string | null;
    reputation: ApplicantReputation | null;
  };
}

export interface ReviewResult {
  application: { id: string; bountyId: string; applicantId: string; status: string };
  bounty: { id: string; title: string; creatorId: string; status: string };
  escrowId: string | null;
  autoRejectedApplicantIds: string[];
}

export class ApplicationsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApplicationsApiError';
  }
}

type Fetch = typeof fetch;
const enc = encodeURIComponent;

async function call<T>(fetchImpl: Fetch, url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, { credentials: 'same-origin', ...init, headers: { Accept: 'application/json', ...init?.headers } });
  } catch {
    throw new ApplicationsApiError('Network error. Check your connection and try again.', 0);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string'
        ? (body as { error: string }).error
        : res.status === 403
          ? 'Only the bounty owner can review applications.'
          : res.status === 409
            ? 'This application was already handled.'
            : 'Something went wrong. Please try again.';
    throw new ApplicationsApiError(msg, res.status);
  }
  return body as T;
}

export function createApplicationsClient(fetchImpl: Fetch = (...a) => fetch(...a)) {
  return {
    list: (bountyId: string) =>
      call<{ applications: BountyApplicationView[] }>(fetchImpl, `/api/bounties/${enc(bountyId)}/applications`),
    review: (bountyId: string, applicationId: string, action: ApplicationAction) =>
      call<ReviewResult>(fetchImpl, `/api/bounties/${enc(bountyId)}/applications/${enc(applicationId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      }),
  };
}

export type ApplicationsClient = ReturnType<typeof createApplicationsClient>;

export type ApplicationSort = 'reputation' | 'budget-asc' | 'timeline' | 'newest';

/** Order applications for review; pending first, then by the chosen key. */
export function sortApplications(list: BountyApplicationView[], sort: ApplicationSort): BountyApplicationView[] {
  const pendingFirst = (a: BountyApplicationView, b: BountyApplicationView) =>
    Number(b.status === 'PENDING') - Number(a.status === 'PENDING');
  const key: Record<ApplicationSort, (a: BountyApplicationView, b: BountyApplicationView) => number> = {
    reputation: (a, b) => (b.applicant.reputation?.score ?? -1) - (a.applicant.reputation?.score ?? -1),
    'budget-asc': (a, b) => a.proposedBudget - b.proposedBudget,
    timeline: (a, b) => a.timeline - b.timeline,
    newest: (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  };
  return [...list].sort((a, b) => pendingFirst(a, b) || key[sort](a, b));
}

/**
 * Apply a review result locally: the reviewed application takes its new
 * status and, on accept, the server's auto-rejected applicants flip too.
 */
export function applyReviewResult(list: BountyApplicationView[], result: ReviewResult): BountyApplicationView[] {
  const rejected = new Set(result.autoRejectedApplicantIds);
  return list.map((a) => {
    if (a.id === result.application.id) return { ...a, status: result.application.status };
    if (a.status === 'PENDING' && rejected.has(a.applicant.id)) return { ...a, status: 'REJECTED' };
    return a;
  });
}

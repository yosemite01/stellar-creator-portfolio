import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApplicationsReview } from './applications-review';
import {
  ApplicationsApiError,
  type ApplicationsClient,
  type BountyApplicationView,
} from '@/lib/bounties/applications-client';

function app(id: string, name: string, over: Partial<BountyApplicationView> = {}, score: number | null = 70): BountyApplicationView {
  return {
    id,
    status: 'PENDING',
    proposal: `Proposal from ${name}`,
    proposedBudget: 1000,
    timeline: 10,
    createdAt: '2026-01-01T00:00:00Z',
    team: null,
    applicant: {
      id: `u-${id}`,
      name,
      avatar: null,
      creatorId: `c-${id}`,
      discipline: 'Design',
      verificationTier: null,
      reputation: score === null ? null : { score, tier: 'trusted', completedBounties: 4, averageRating: 4.6 },
    },
    ...over,
  };
}

function client(over: Partial<ApplicationsClient>): ApplicationsClient {
  return { list: vi.fn(), review: vi.fn(), ...over } as ApplicationsClient;
}

describe('ApplicationsReview', () => {
  it('hides itself for non-owners', async () => {
    const c = client({ list: vi.fn().mockRejectedValue(new ApplicationsApiError('x', 403)) });
    const { container } = render(<ApplicationsReview bountyId="b1" client={c} />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('shows errors when not owner-only', async () => {
    const c = client({ list: vi.fn().mockRejectedValue(new ApplicationsApiError('Server down', 500)) });
    render(<ApplicationsReview bountyId="b1" client={c} ownerOnly={false} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Server down');
  });

  it('lists applicants best reputation first and flags over-budget bids', async () => {
    const c = client({
      list: vi.fn().mockResolvedValue({
        applications: [app('a', 'Ada', { proposedBudget: 1800 }, 50), app('b', 'Ben', {}, 92), app('n', 'Nia', {}, null)],
      }),
    });
    render(<ApplicationsReview bountyId="b1" bountyBudget={1500} client={c} />);
    const items = await screen.findAllByRole('listitem');
    expect(within(items[0]).getByText('Ben')).toBeInTheDocument();
    expect(within(items[2]).getByText('New creator')).toBeInTheDocument();
    expect(screen.getByTitle('Above your posted budget')).toHaveTextContent('$1,800');
    expect(screen.getByText(/3 total · 3 pending/)).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'budget-asc' } });
    expect(within(screen.getAllByRole('listitem')[0]).queryByText('Ada')).not.toBeInTheDocument();
  });

  it('accepts after confirmation, links to the new escrow and auto-declines the rest', async () => {
    const review = vi.fn().mockResolvedValue({
      application: { id: 'b', bountyId: 'b1', applicantId: 'u-b', status: 'ACCEPTED' },
      bounty: { id: 'b1', title: 't', creatorId: 'o', status: 'IN_PROGRESS' },
      escrowId: 'esc-1',
      autoRejectedApplicantIds: ['u-a'],
    });
    const c = client({ list: vi.fn().mockResolvedValue({ applications: [app('a', 'Ada'), app('b', 'Ben', {}, 90)] }), review });
    render(<ApplicationsReview bountyId="b1" client={c} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Accept' }))[0]);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('The other 1 pending application will be declined automatically.');
    fireEvent.click(within(dialog).getByRole('button', { name: /accept and open escrow/i }));
    await waitFor(() => expect(review).toHaveBeenCalledWith('b1', 'b', 'accept'));
    expect(await screen.findByRole('link', { name: 'Plan milestones' })).toHaveAttribute('href', '/dashboard/escrows?escrow=esc-1');
    expect(screen.getByText('accepted')).toBeInTheDocument();
    expect(screen.getByText('rejected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
  });

  it('rejects directly and surfaces conflicts', async () => {
    const review = vi.fn().mockRejectedValue(new ApplicationsApiError('Application is WITHDRAWN', 409));
    const c = client({ list: vi.fn().mockResolvedValue({ applications: [app('a', 'Ada')] }), review });
    render(<ApplicationsReview bountyId="b1" client={c} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reject Ada' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Application is WITHDRAWN');
    expect(review).toHaveBeenCalledWith('b1', 'a', 'reject');
  });
});

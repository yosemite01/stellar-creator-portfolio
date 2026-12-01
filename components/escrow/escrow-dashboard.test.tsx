import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EscrowDashboard } from './escrow-dashboard';
import {
  EscrowApiError,
  type EscrowClient,
  type EscrowListItem,
  type EscrowMilestone,
  type EscrowWithMilestones,
} from '@/lib/escrow/milestones-client';

function ms(over: Partial<EscrowMilestone> & { id: string; position: number }): EscrowMilestone {
  return {
    title: `Milestone ${over.id}`,
    description: null,
    amount: 500,
    status: 'pending',
    submissionNote: null,
    submittedAt: null,
    releasedAt: null,
    releasedAmount: null,
    refundedAmount: null,
    ...over,
  };
}

function escrow(id: string, role: 'client' | 'creator', milestones: EscrowMilestone[]): EscrowListItem {
  const amount = milestones.reduce((s, m) => s + m.amount, 0);
  return {
    role,
    escrow: { id, bountyId: `b-${id}`, clientId: 'c', creatorId: 'k', amount, releasedAmount: 0, refundedAmount: 0, heldAmount: amount, status: 'active' },
    milestones,
  };
}

function makeClient(over: Partial<EscrowClient> = {}): EscrowClient {
  return {
    list: vi.fn().mockResolvedValue({ escrows: [] }),
    get: vi.fn(),
    submit: vi.fn(),
    release: vi.fn(),
    dispute: vi.fn(),
    ...over,
  } as EscrowClient;
}

describe('EscrowDashboard states', () => {
  it('shows a sign-in prompt on 401', async () => {
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockRejectedValue(new EscrowApiError('x', 401)) })} />);
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth/login?callbackUrl=/dashboard/escrows');
  });

  it('degrades gracefully when the API is not deployed', async () => {
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockRejectedValue(new EscrowApiError('x', 404)) })} />);
    expect(await screen.findByText(/aren't available on this deployment/)).toBeInTheDocument();
  });

  it('shows errors with a retry', async () => {
    const list = vi.fn().mockRejectedValueOnce(new EscrowApiError('Boom', 500)).mockResolvedValue({ escrows: [] });
    render(<EscrowDashboard client={makeClient({ list })} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('No escrows yet')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });
});

describe('EscrowDashboard with escrows', () => {
  const clientSide = escrow('e1', 'client', [
    ms({ id: 'a', position: 0, status: 'released', releasedAmount: 500 }),
    ms({ id: 'b', position: 1, status: 'submitted', submissionNote: 'Figma link inside' }),
    ms({ id: 'c', position: 2 }),
  ]);
  const creatorSide = escrow('e2', 'creator', [ms({ id: 'x', position: 0, status: 'released' })]);

  it('summarises totals and puts escrows needing attention first', async () => {
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockResolvedValue({ escrows: [creatorSide, clientSide] }) })} />);
    const boards = await screen.findAllByRole('region');
    expect(boards[0]).toHaveAccessibleName('Needs your attention');
    expect(screen.getByText('Held in escrow').nextSibling).toHaveTextContent('$2,000');
    expect(screen.getByText('Need your attention').nextSibling).toHaveTextContent('1');
    expect(within(boards[0]).getByText(/Figma link inside/)).toBeInTheDocument();
  });

  it('filters by role', async () => {
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockResolvedValue({ escrows: [creatorSide, clientSide] }) })} />);
    await screen.findAllByRole('region');
    fireEvent.click(screen.getByRole('radio', { name: 'As creator' }));
    expect(screen.getAllByRole('region')).toHaveLength(1);
  });

  it('releases a milestone after confirmation and applies the server state', async () => {
    const released: EscrowWithMilestones = {
      escrow: { ...clientSide.escrow, releasedAmount: 1000, heldAmount: 500 },
      milestones: clientSide.milestones.map((m) => (m.id === 'b' ? { ...m, status: 'released' as const } : m)),
    };
    const release = vi.fn().mockResolvedValue(released);
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockResolvedValue({ escrows: [clientSide] }), release })} />);
    const releaseButtons = await screen.findAllByRole('button', { name: /^Release \$500$/ });
    fireEvent.click(releaseButtons[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/can't be clawed back/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Release funds' }));
    await waitFor(() => expect(release).toHaveBeenCalledWith('e1', 'b'));
    expect(await screen.findByRole('status')).toHaveTextContent('$500 released for “Milestone b”');
    expect(screen.getAllByRole('button', { name: /^Release \$500$/ })).toHaveLength(1);
  });

  it('validates dispute reasons and shows API errors', async () => {
    const dispute = vi.fn().mockRejectedValue(new EscrowApiError('Milestone is released', 409));
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockResolvedValue({ escrows: [clientSide] }), dispute })} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Dispute' }))[0]);
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Open dispute' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'The source files were never delivered.' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Milestone is released');
    expect(dispute).toHaveBeenCalledWith('e1', 'b', 'The source files were never delivered.');
  });

  it('lets the creator submit a pending milestone with a note', async () => {
    const item = escrow('e3', 'creator', [ms({ id: 'p', position: 0 })]);
    const submit = vi.fn().mockResolvedValue({
      escrow: item.escrow,
      milestones: [{ ...item.milestones[0], status: 'submitted', submissionNote: 'Ready' }],
    });
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockResolvedValue({ escrows: [item] }), submit })} />);
    fireEvent.click(await screen.findByRole('button', { name: /submit for review/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/note to the client/i), { target: { value: 'Ready' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith('e3', 'p', 'Ready'));
    expect(await screen.findByText(/Submission note:/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /submit for review/i })).not.toBeInTheDocument();
  });
});

describe('milestone planning and deep links', () => {
  const single = escrow('e9', 'client', [ms({ id: 'full', position: 0, title: 'Full delivery', amount: 1000 })]);

  it('splits a single-milestone escrow into a balanced plan', async () => {
    const plan = vi.fn().mockImplementation(async (_id: string, items: { title: string; amount: number }[]) => ({
      escrow: single.escrow,
      milestones: items.map((it, i) => ms({ id: `n${i}`, position: i, title: it.title, amount: it.amount })),
    }));
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockResolvedValue({ escrows: [single] }), plan })} />);
    fireEvent.click(await screen.findByRole('button', { name: /split into milestones/i }));

    fireEvent.click(screen.getByRole('button', { name: /add milestone/i }));
    fireEvent.change(screen.getByLabelText('Milestone 1 title'), { target: { value: 'Drafts' } });
    fireEvent.change(screen.getByLabelText('Milestone 2 title'), { target: { value: 'Final files' } });
    // The new row starts with the unallocated remainder (0 here), which the API rejects.
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));
    expect(await screen.findByText('Amount must be a whole number above 0.')).toBeInTheDocument();
    expect(plan).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /split evenly/i }));
    expect(screen.getByText('Balanced')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));
    await waitFor(() =>
      expect(plan).toHaveBeenCalledWith('e9', [
        { title: 'Drafts', description: '', amount: 500 },
        { title: 'Final files', description: '', amount: 500 },
      ]),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Plan saved: 2 milestones.');
    expect(screen.getByText('Final files')).toBeInTheDocument();
  });

  it('does not offer planning to the creator or once work has started', async () => {
    const started = escrow('e10', 'client', [ms({ id: 's', position: 0, status: 'submitted' })]);
    const asCreator = escrow('e11', 'creator', [ms({ id: 'c', position: 0 })]);
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockResolvedValue({ escrows: [started, asCreator] }) })} />);
    await screen.findAllByRole('region');
    expect(screen.queryByRole('button', { name: /split into milestones|edit plan/i })).not.toBeInTheDocument();
  });

  it('puts the escrow named in ?escrow= first and highlights it', async () => {
    window.history.replaceState(null, '', '/dashboard/escrows?escrow=e11');
    const a = escrow('e10', 'client', [ms({ id: 's', position: 0, status: 'submitted' })]);
    const b = escrow('e11', 'creator', [ms({ id: 'c', position: 0, status: 'released' })]);
    render(<EscrowDashboard client={makeClient({ list: vi.fn().mockResolvedValue({ escrows: [a, b] }) })} />);
    await waitFor(() => expect(screen.getAllByRole('region')[0]).toHaveAttribute('id', 'escrow-e11'));
    expect(screen.getAllByRole('region')[0].className).toMatch(/ring-2/);
    window.history.replaceState(null, '', '/');
  });
});

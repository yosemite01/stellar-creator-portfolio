import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/lib/trpc-client', () => ({
  trpc: {
    bounties: { list: { useQuery: () => ({ data: undefined, isLoading: false }) } },
    escrow: { create: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) } },
  },
}));

vi.mock('@/lib/escrow/allowed-tokens', () => ({
  getAllowedEscrowTokens: () => [{ code: 'USDC', contractId: 'CUSDC123' }],
  isAllowedEscrowToken: (addr: string) => addr === 'CUSDC123',
}));

vi.mock('@/lib/soroban/simulate-before-sign', () => ({
  simulateForFeeEstimate: vi.fn(),
}));

import BountiesClient from '@/app/bounties/BountiesClient';
import { FundBountyModal } from '@/app/bounties/[id]/components/fund-bounty-modal';
import { FeaturedBounties } from '@/components/bounties/featured-bounties';
import { MilestoneTracker } from '@/components/bounties/milestone-tracker';
import { BoardFiltersPanel } from '@/components/bounties/board/board-filters';
import { bounties } from '@/lib/services/creators-data';
import { EMPTY_FILTERS } from '@/lib/bounties/board';

beforeEach(() => {
  window.history.replaceState(null, '', '/bounties');
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('Bounty flows accessibility (#2002)', () => {
  it('ApplyModal traps focus, links validation errors via aria-describedby, and restores focus on Escape', async () => {
    render(<BountiesClient bounties={bounties.slice(0, 2)} />);

    const applyButton = screen.getAllByRole('button', { name: /^apply to /i })[0];
    applyButton.focus();
    fireEvent.click(applyButton);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-describedby', 'apply-modal-escrow-note');

    // Trigger validation error on empty proposal
    fireEvent.click(screen.getByRole('button', { name: /submit/i }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/proposal is required/i);
    const proposal = screen.getByLabelText(/^proposal$/i);
    expect(proposal).toHaveAttribute('aria-invalid', 'true');
    expect(proposal.getAttribute('aria-describedby')).toContain(alert.id);

    // Pressing Escape dismisses the modal and restores focus to trigger
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(applyButton);
  });

  it('FundBountyModal traps focus, exposes dialog labels, and closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <FundBountyModal
        bountyId="b-1"
        bountyTitle="Brand Design"
        budget={1000}
        currency="USDC"
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'fund-modal-title');
    expect(dialog).toHaveAttribute('aria-describedby', 'fund-modal-desc');

    // Trigger validation error and check aria-describedby linkage
    fireEvent.click(screen.getByRole('button', { name: /deposit funds/i }));
    const alert = screen.getByRole('alert');
    expect(alert.id).toBe('fund-modal-error');
    const payer = screen.getByLabelText(/your stellar wallet address/i);
    expect(payer).toHaveAttribute('aria-invalid', 'true');
    expect(payer).toHaveAttribute('aria-describedby', 'fund-modal-error');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('FeaturedBounties uses semantic article/link structure with no nested interactive buttons', () => {
    render(<FeaturedBounties />);
    const articles = screen.getAllByRole('article');
    expect(articles.length).toBeGreaterThan(0);

    for (const article of articles) {
      const links = article.querySelectorAll('a[href]');
      const buttons = article.querySelectorAll('button');
      expect(links.length).toBe(1);
      expect(buttons.length).toBe(0);
    }
  });

  it('MilestoneTracker links accordion triggers to panels and labels progressbar and inputs', () => {
    render(
      <MilestoneTracker
        role="client"
        milestones={[
          {
            id: 'm1',
            title: 'Wireframes',
            description: 'Initial flows',
            amount: 500,
            status: 'in-review',
            comments: [],
          },
        ]}
      />,
    );

    const progress = screen.getByRole('progressbar');
    expect(progress).toHaveAttribute('aria-label', 'Milestone completion progress');

    const trigger = screen.getByRole('button', { name: /wireframes/i });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', 'milestone-panel-m1');
    expect(screen.getByRole('region', { name: /details for milestone wireframes/i })).toBeInTheDocument();

    expect(screen.getByLabelText(/add a comment on wireframes/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /request changes/i }));
    expect(screen.getByLabelText(/describe what needs to be changed for wireframes/i)).toBeInTheDocument();
  });

  it('BoardFiltersPanel links inverted budget error to min and max inputs via aria-describedby', () => {
    render(
      <BoardFiltersPanel
        filters={{ ...EMPTY_FILTERS, minBudget: 5000, maxBudget: 100 }}
        onChange={vi.fn()}
        categories={['Design']}
        skills={['Figma']}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert.id).toBeTruthy();
    expect(screen.getByLabelText('Minimum budget')).toHaveAttribute('aria-describedby', alert.id);
    expect(screen.getByLabelText('Maximum budget')).toHaveAttribute('aria-describedby', alert.id);
  });
});

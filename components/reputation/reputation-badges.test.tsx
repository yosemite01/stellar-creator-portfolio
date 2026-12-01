import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ReputationBadges, ReputationPanel } from './reputation-badges';

const strong = {
  verification: { status: 'verified' as const, badges: ['certified' as const] },
  rating: 4.9,
  reviewCount: 38,
  responseTime: '1 hour',
  stats: { projects: 45, clients: 20, experience: 8 },
};

const newcomer = {
  verification: { status: 'unverified' as const },
  rating: 0,
  reviewCount: 0,
  responseTime: undefined,
  stats: { projects: 3, clients: 1, experience: 1 },
};

describe('ReputationBadges', () => {
  it('lists earned badges with accessible labels', () => {
    render(<ReputationBadges creator={strong} />);
    const list = screen.getByRole('list', { name: 'Reputation badges' });
    const labels = within(list).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'));
    expect(labels.some((l) => l?.startsWith('Verified:'))).toBe(true);
    expect(labels.some((l) => l?.startsWith('Top Rated:'))).toBe(true);
    expect(labels.some((l) => l?.startsWith('Certified:'))).toBe(true);
    expect(labels.some((l) => l?.startsWith('Prolific:'))).toBe(false);
  });

  it('caps visible badges and shows the overflow count', () => {
    render(<ReputationBadges creator={strong} max={2} />);
    expect(screen.getByLabelText(/more badges$/)).toHaveTextContent(/^\+\d+$/);
  });

  it('renders icons only in compact mode', () => {
    render(<ReputationBadges creator={strong} compact />);
    expect(screen.queryByText('Top Rated')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Top Rated:/)).toBeInTheDocument();
  });

  it('renders nothing when no badge is earned', () => {
    const { container } = render(<ReputationBadges creator={newcomer} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ReputationPanel', () => {
  it('shows score, tier and breakdown', () => {
    render(<ReputationPanel creator={strong} />);
    expect(screen.getByRole('img', { name: /Reputation score \d+ out of 100, (Gold|Platinum) tier/ })).toBeInTheDocument();
    expect(screen.getByText('Client ratings')).toBeInTheDocument();
    expect(screen.getByText('Verification')).toBeInTheDocument();
  });

  it('shows locked badges with progress and the next milestone', () => {
    render(<ReputationPanel creator={newcomer} />);
    const summary = screen.getByText(/still to earn/);
    expect(summary).toHaveTextContent(/next: /);
    fireEvent.click(summary);
    const bar = screen.getByRole('progressbar', { name: 'Prolific progress' });
    expect(bar).toHaveAttribute('aria-valuenow', '6');
    expect(screen.getByText('47 more projects')).toBeInTheDocument();
  });
});

describe('ReputationPanel with a platform score', () => {
  it('prefers the server score when the creator exists', async () => {
    const { vi } = await import('vitest');
    const { waitFor } = await import('@testing-library/react');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ creatorId: 'c1', score: 77, tier: 'trusted', completedBounties: 9, reviewCount: 5, averageRating: 4.8, disputesTotal: 2, disputesLost: 1, computedAt: '2026-01-01T00:00:00Z', components: { quality: 0.9, volume: 0.5, reliability: 0.8 } }),
          { status: 200 },
        ),
      ),
    );
    try {
      render(<ReputationPanel creator={newcomer} creatorId="c1" />);
      await waitFor(() => expect(screen.getByRole('img', { name: 'Reputation score 77 out of 100, Trusted tier' })).toBeInTheDocument());
      expect(screen.getByText('Disputes lost')).toBeInTheDocument();
      expect(screen.getByText(/Platform score/)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the local estimate when the creator is not in the database', async () => {
    const { vi } = await import('vitest');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"error":"nf"}', { status: 404 })));
    try {
      render(<ReputationPanel creator={strong} creatorId="alex-studio" />);
      expect(await screen.findByText('Estimated from profile stats')).toBeInTheDocument();
      expect(screen.getByText('Client ratings')).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

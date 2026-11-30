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

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';

const listData: { current: unknown } = { current: undefined };
vi.mock('@/lib/trpc-client', () => ({
  trpc: {
    bounties: { list: { useQuery: () => ({ data: listData.current, isLoading: false }) } },
    escrow: { create: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) } },
  },
}));

import BountiesClient from './BountiesClient';
import { bounties } from '@/lib/services/creators-data';
import { MY_SKILLS_KEY, SAVED_SEARCHES_KEY } from '@/lib/bounties/board';
import { formatDue } from '@/components/bounties/board/bounty-board-card';

beforeEach(() => {
  listData.current = undefined;
  window.history.replaceState(null, '', '/bounties');
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const renderBoard = () => render(<BountiesClient bounties={bounties} />);
const showing = (n: number) => screen.getByText(`Showing ${n} bounties`);

describe('bounty board search, filters and sort', () => {
  it('filters by free text across title, tags and skills', () => {
    renderBoard();
    fireEvent.change(screen.getByLabelText('Search bounties'), { target: { value: 'soroban' } });
    const expected = bounties.filter((b) =>
      [b.title, b.description, ...b.tags, ...b.requiredSkills].join(' ').toLowerCase().includes('soroban'),
    );
    expect(showing(expected.length)).toBeTruthy();
  });

  it('combines several difficulties', () => {
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: /^beginner$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^expert$/i }));
    const n = bounties.filter((b) => b.difficulty === 'beginner' || b.difficulty === 'expert').length;
    expect(showing(n)).toBeTruthy();
  });

  it('filters by skill chips and lets you remove them', () => {
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: 'Filter by skill Figma' }));
    const n = bounties.filter((b) => [...b.tags, ...b.requiredSkills].includes('Figma')).length;
    expect(showing(n)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove skill Figma' }));
    expect(showing(bounties.length)).toBeTruthy();
  });

  it('applies a budget range and flags an inverted range', () => {
    renderBoard();
    fireEvent.change(screen.getByLabelText('Minimum budget'), { target: { value: '3000' } });
    expect(showing(bounties.filter((b) => b.budget >= 3000).length)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Maximum budget'), { target: { value: '100' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/minimum is higher/i);
  });

  it('sorts by highest budget', () => {
    renderBoard();
    fireEvent.change(screen.getByLabelText('Sort bounties'), { target: { value: 'budget-desc' } });
    const titles = screen.getAllByRole('article').map((a) => within(a).getByRole('heading').textContent);
    const top = [...bounties].sort((a, b) => b.budget - a.budget)[0];
    expect(titles[0]).toBe(top.title);
  });

  it('links each card to its detail page and offers progress for in-progress work', () => {
    renderBoard();
    const inProgress = bounties.find((b) => b.status === 'in-progress')!;
    expect(screen.getByRole('link', { name: inProgress.title })).toHaveAttribute('href', `/bounties/${inProgress.id}`);
    expect(screen.getByRole('link', { name: `View progress of ${inProgress.title}` })).toBeInTheDocument();
  });

  it('falls back to seed data when the API returns no rows', () => {
    listData.current = { bounties: [] };
    renderBoard();
    expect(showing(bounties.length)).toBeTruthy();
  });

  it('uses API rows when present', () => {
    listData.current = {
      bounties: [
        { id: 'db-1', title: 'From the database', description: 'x', budget: 10, category: null, difficulty: 'BEGINNER', tags: [], status: 'OPEN', createdAt: new Date().toISOString(), deadline: null },
      ],
    };
    renderBoard();
    expect(showing(1)).toBeTruthy();
    expect(screen.getByText('From the database')).toBeInTheDocument();
  });
});

describe('URL state', () => {
  it('restores filters from the query string', async () => {
    window.history.replaceState(null, '', '/bounties?difficulty=expert&sort=budget-asc');
    renderBoard();
    await waitFor(() => expect(showing(bounties.filter((b) => b.difficulty === 'expert').length)).toBeTruthy());
    expect(screen.getByRole('button', { name: /^expert$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Sort bounties')).toHaveValue('budget-asc');
  });

  it('writes filters back to the URL', async () => {
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: /^advanced$/i }));
    await waitFor(() => expect(window.location.search).toBe('?difficulty=advanced'));
  });
});

describe('saved searches', () => {
  it('saves, re-applies and deletes a search', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('Expert gigs');
    renderBoard();
    const save = screen.getByRole('button', { name: /save search/i });
    expect(save).toBeDisabled(); // nothing to save yet

    fireEvent.click(screen.getByRole('button', { name: /^expert$/i }));
    fireEvent.click(screen.getByRole('button', { name: /save search/i }));
    expect(JSON.parse(window.localStorage.getItem(SAVED_SEARCHES_KEY)!)[0].name).toBe('Expert gigs');
    expect(screen.getByRole('button', { name: /^saved$/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /reset all filters/i }));
    expect(showing(bounties.length)).toBeTruthy();

    const chip = within(screen.getByRole('list', { name: 'Saved searches' })).getByRole('button', { name: /^Expert gigs/ });
    fireEvent.click(chip);
    expect(showing(bounties.filter((b) => b.difficulty === 'expert').length)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Delete saved search Expert gigs' }));
    expect(screen.queryByRole('list', { name: 'Saved searches' })).not.toBeInTheDocument();
  });

  it('does nothing when the name prompt is cancelled', () => {
    vi.spyOn(window, 'prompt').mockReturnValue(null);
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: /^expert$/i }));
    fireEvent.click(screen.getByRole('button', { name: /save search/i }));
    expect(window.localStorage.getItem(SAVED_SEARCHES_KEY)).toBeNull();
  });
});

describe('recommendations', () => {
  it('asks for skills first, then recommends matching open bounties', async () => {
    renderBoard();
    const region = await screen.findByRole('region', { name: /recommended for you/i });
    fireEvent.click(within(region).getByRole('button', { name: 'My skill Copywriting' }));
    fireEvent.click(within(region).getByRole('button', { name: 'Done' }));
    expect(JSON.parse(window.localStorage.getItem(MY_SKILLS_KEY)!)).toEqual(['Copywriting']);

    const recs = Array.from(within(region).getByRole('list', { name: 'Recommended bounties' }).children) as HTMLElement[];
    expect(recs.length).toBeGreaterThan(0);
    // Only open bounties needing Copywriting qualify.
    const titles = recs.map((li) => within(li).getByRole('link').textContent);
    for (const t of titles) {
      const b = bounties.find((x) => x.title === t)!;
      expect(b.status).toBe('open');
      expect([...b.tags, ...b.requiredSkills]).toContain('Copywriting');
    }
  });

  it('opens the apply modal from a recommendation', async () => {
    window.localStorage.setItem(MY_SKILLS_KEY, JSON.stringify(['SEO']));
    renderBoard();
    fireEvent.click(await screen.findByRole('button', { name: /\(recommended\)$/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('formatDue', () => {
  const now = 1_000_000_000_000;
  it('describes deadlines relative to now', () => {
    expect(formatDue(null, now)).toBeNull();
    expect(formatDue(now - 86_400_000, now)).toBe('Closed');
    expect(formatDue(now, now)).toBe('Due today');
    expect(formatDue(now + 86_400_000, now)).toBe('Due tomorrow');
    expect(formatDue(now + 5 * 86_400_000, now)).toBe('Due in 5 days');
  });
});

describe('server recommendations', () => {
  it('prefers profile-based matches and hides ones marked "not for me"', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/bounties/recommended?')) {
        return new Response(
          JSON.stringify({
            recommendations: [
              { bounty: { id: 'bounty-7', title: 'Server pick A', budget: 900, deadline: null, category: null, tags: [], difficulty: null }, score: 91, reasons: ['Uses your Copywriting skill'], matchedSkills: ['Copywriting'] },
              { bounty: { id: 'bounty-8', title: 'Server pick B', budget: 2200, deadline: null, category: null, tags: [], difficulty: null }, score: 70, reasons: ['Similar to past work'], matchedSkills: [] },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === '/api/bounties/recommended/feedback') {
        expect(JSON.parse(String(init?.body))).toMatchObject({ bountyId: 'bounty-8', helpful: false });
        return new Response('{}', { status: 201 });
      }
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      renderBoard();
      const region = await screen.findByRole('region', { name: /recommended for you/i });
      expect(await within(region).findByText('Server pick A')).toBeInTheDocument();
      expect(within(region).getByText('Based on your creator profile')).toBeInTheDocument();
      fireEvent.click(within(region).getByRole('button', { name: 'Not for me: Server pick B' }));
      expect(within(region).queryByText('Server pick B')).not.toBeInTheDocument();
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/bounties/recommended/feedback', expect.anything()));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

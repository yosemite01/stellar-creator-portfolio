import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
const setTheme = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light', setTheme }) }));

import { CommandPalette, OPEN_PALETTE_EVENT, OPEN_WALLET_EVENT } from './command-palette';
import { RECENT_KEY } from '@/lib/search/palette';

beforeAll(() => {
  // cmdk and Radix rely on these, which jsdom lacks.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= vi.fn();
});

beforeEach(() => {
  push.mockReset();
  setTheme.mockReset();
  window.localStorage.clear();
});

function openWithShortcut() {
  act(() => {
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  });
}

// The dialog is code-split (next/dynamic), so its first appearance waits on a
// chunk import; allow for a slow first load.
describe('CommandPalette', () => {
  it('opens with Ctrl+K and shows default pages and actions', async () => {
    render(<CommandPalette />);
    openWithShortcut();
    expect(await screen.findByRole('dialog', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Toggle dark mode')).toBeInTheDocument();
    expect(screen.getByText('Bounties')).toBeInTheDocument();
  });

  it('opens from the custom event', async () => {
    render(<CommandPalette />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_PALETTE_EVENT));
    });
    expect(await screen.findByRole('dialog', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('searches lazily loaded creators and navigates on select', async () => {
    render(<CommandPalette />);
    openWithShortcut();
    const input = await screen.findByRole('combobox', {}, { timeout: 5000 });
    fireEvent.change(input, { target: { value: 'alex' } });
    const option = await screen.findByText('Alex Chen');
    fireEvent.click(option);
    expect(push).toHaveBeenCalledWith('/creators/alex-studio');
    expect(JSON.parse(window.localStorage.getItem(RECENT_KEY)!)).toEqual(['creator:alex-studio']);
  });

  it('finds bounties by skill keyword', async () => {
    render(<CommandPalette />);
    openWithShortcut();
    fireEvent.change(await screen.findByRole('combobox', {}, { timeout: 5000 }), { target: { value: 'markdown' } });
    expect(await screen.findByText('Technical Documentation for API')).toBeInTheDocument();
  });

  it('shows an empty state for no matches', async () => {
    render(<CommandPalette />);
    openWithShortcut();
    fireEvent.change(await screen.findByRole('combobox', {}, { timeout: 5000 }), { target: { value: 'zzqqxx' } });
    expect(await screen.findByText(/No results for/)).toBeInTheDocument();
  });

  it('runs the theme and wallet actions', async () => {
    const onWallet = vi.fn();
    window.addEventListener(OPEN_WALLET_EVENT, onWallet);
    render(<CommandPalette />);

    openWithShortcut();
    fireEvent.click(await screen.findByText('Toggle dark mode'));
    expect(setTheme).toHaveBeenCalledWith('dark');

    openWithShortcut();
    fireEvent.click(await screen.findByText('Connect wallet'));
    expect(onWallet).toHaveBeenCalled();
    window.removeEventListener(OPEN_WALLET_EVENT, onWallet);
  });

  it('lists recent picks first when reopened', async () => {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(['page:leaderboard']));
    render(<CommandPalette />);
    openWithShortcut();
    await waitFor(() => expect(screen.getByText('Recent')).toBeInTheDocument());
    expect(screen.getByText('Leaderboard')).toBeInTheDocument();
  });

  it('ignores "/" while typing in a field', () => {
    render(
      <>
        <input aria-label="other" />
        <CommandPalette />
      </>,
    );
    const other = screen.getByLabelText('other');
    fireEvent.keyDown(other, { key: '/' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

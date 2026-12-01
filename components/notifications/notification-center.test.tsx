import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
let socket: { onMessage?: (m: { type: string; data: unknown }) => void; isConnected: boolean } = { isConnected: false };
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/useWebSocket', () => ({
  useWebSocket: (opts: { onMessage: (m: { type: string; data: unknown }) => void }) => {
    socket.onMessage = opts.onMessage;
    return { isConnected: socket.isConnected };
  },
}));

import { NotificationCenter } from './notification-center';

const now = new Date();
const api = {
  notifications: [
    { id: 'n1', title: 'New application', body: 'Ada applied', read: false, createdAt: now.toISOString(), bountyId: 'b1', applicationId: 'a1' },
    { id: 'n2', title: 'Milestone released', body: '$500 paid', read: true, createdAt: new Date(now.getTime() - 3 * 86_400_000).toISOString(), bountyId: 'b2', applicationId: null },
  ],
};

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  push.mockReset();
  socket = { isConnected: false };
  fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith('/api/notifications?')) return new Response(JSON.stringify(api), { status: 200 });
    return new Response('{}', { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

async function openPanel() {
  render(<NotificationCenter />);
  const trigger = await screen.findByRole('button', { name: 'Notifications (1 unread)' });
  fireEvent.click(trigger);
  return { trigger, panel: await screen.findByRole('dialog', { name: 'Notifications' }) };
}

describe('NotificationCenter', () => {
  it('shows API notifications with real dates, grouped by day', async () => {
    const { trigger, panel } = await openPanel();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(within(panel).getByRole('region', { name: 'Today' })).toHaveTextContent('New application');
    expect(within(panel).getByRole('region', { name: 'Earlier' })).toHaveTextContent('Milestone released');
    expect(panel).toHaveTextContent('just now');
    expect(panel).not.toHaveTextContent('Invalid Date');
  });

  it('filters to unread', async () => {
    const { panel } = await openPanel();
    fireEvent.click(within(panel).getByRole('tab', { name: /Unread/ }));
    expect(panel).not.toHaveTextContent('Milestone released');
  });

  it('opens the derived link and marks it read', async () => {
    const { panel } = await openPanel();
    fireEvent.click(within(panel).getByRole('button', { name: /Unread:\s*New application/ }));
    expect(push).toHaveBeenCalledWith('/bounties/b1');
    expect(fetchMock).toHaveBeenCalledWith('/api/notifications/n1/read', expect.objectContaining({ method: 'PATCH' }));
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('marks all read and closes on Escape, returning focus', async () => {
    const { trigger, panel } = await openPanel();
    fireEvent.click(within(panel).getByRole('button', { name: /mark all read/i }));
    expect(fetchMock).toHaveBeenCalledWith('/api/notifications/read-all', expect.objectContaining({ method: 'PATCH' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(trigger);
  });

  it('adds realtime notifications and ignores malformed ones', async () => {
    const { panel } = await openPanel();
    act(() => {
      socket.onMessage?.({ type: 'notification:created', data: { id: 'n3', title: 'Dispute opened', body: '', read: false, createdAt: new Date().toISOString() } });
      socket.onMessage?.({ type: 'notification:created', data: { id: 'bad', title: 'no date' } });
    });
    expect(within(panel).getByText('Dispute opened')).toBeInTheDocument();
    expect(within(panel).queryByText('no date')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications (2 unread)' })).toBeInTheDocument();
  });

  it('asks signed-out users to sign in', async () => {
    fetchMock.mockImplementation(async () => new Response('{"error":"Unauthorized"}', { status: 401 }));
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(await screen.findByText('Sign in to see your notifications.')).toBeInTheDocument();
  });

  it('uses no nested buttons', async () => {
    const { panel } = await openPanel();
    for (const b of within(panel).getAllByRole('button')) {
      expect(b.querySelector('button')).toBeNull();
    }
  });
});

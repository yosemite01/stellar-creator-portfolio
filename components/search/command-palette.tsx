'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Search } from 'lucide-react';
import { Kbd } from '@/components/ui/kbd';
import { Button } from '@/components/ui/button';
import type { PaletteItem } from '@/lib/search/palette';

export const PAGE_ITEMS: PaletteItem[] = [
  { id: 'page:home', group: 'Pages', title: 'Home', href: '/' },
  { id: 'page:creators', group: 'Pages', title: 'Creators', href: '/creators', keywords: ['portfolio', 'talent', 'hire', 'freelance'] },
  { id: 'page:bounties', group: 'Pages', title: 'Bounties', href: '/bounties', keywords: ['jobs', 'gigs', 'marketplace'] },
  { id: 'page:leaderboard', group: 'Pages', title: 'Leaderboard', href: '/leaderboard', keywords: ['top', 'ranking'] },
  { id: 'page:compare', group: 'Pages', title: 'Compare creators', href: '/compare' },
  { id: 'page:messages', group: 'Pages', title: 'Messages', href: '/messages', keywords: ['chat', 'inbox'] },
  { id: 'page:my-bounties', group: 'Pages', title: 'My bounties', href: '/dashboard/bounties', keywords: ['applications', 'applicants', 'hire', 'review'] },
  { id: 'page:escrows', group: 'Pages', title: 'Escrows', href: '/dashboard/escrows', keywords: ['milestones', 'release', 'dispute', 'payments'] },
  { id: 'page:earnings', group: 'Pages', title: 'Earnings', href: '/dashboard/earnings', keywords: ['payouts', 'income'] },
  { id: 'page:analytics', group: 'Pages', title: 'Analytics', href: '/profile/analytics', keywords: ['stats', 'charts'] },
  { id: 'page:profile', group: 'Pages', title: 'Edit profile', href: '/profile/edit', keywords: ['settings', 'portfolio'] },
  { id: 'page:files', group: 'Pages', title: 'Files', href: '/dashboard/files', keywords: ['ipfs', 'storage', 'uploads'] },
  { id: 'page:api-keys', group: 'Pages', title: 'API keys', href: '/dashboard/api-keys', keywords: ['developer', 'tokens', 'graphql'] },
  { id: 'page:onboarding', group: 'Pages', title: 'Get started', href: '/onboarding', keywords: ['onboarding', 'setup'] },
  { id: 'page:about', group: 'Pages', title: 'About', href: '/about' },
];

export const ACTION_ITEMS: PaletteItem[] = [
  { id: 'action:theme', group: 'Actions', title: 'Toggle dark mode', keywords: ['theme', 'light', 'dark'] },
  { id: 'action:wallet', group: 'Actions', title: 'Connect wallet', keywords: ['freighter', 'albedo', 'stellar', 'xbull'] },
];

/** Custom event the header listens for to open its wallet modal. */
export const OPEN_WALLET_EVENT = 'tamgora:open-wallet';
/** Custom event any component can dispatch to open the palette. */
export const OPEN_PALETTE_EVENT = 'tamgora:open-palette';

const CommandPaletteDialog = dynamic(
  () => import('./command-palette-dialog').then((m) => m.CommandPaletteDialog),
  { ssr: false },
);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  // The dialog chunk is only requested the first time the palette opens.
  const [requested, setRequested] = useState(false);
  const [query, setQuery] = useState('');

  // Every open starts from an empty query.
  const setOpenFresh = useCallback((next: boolean | ((o: boolean) => boolean)) => {
    setQuery('');
    setRequested(true);
    setOpen(next);
  }, []);

  // Global shortcuts: Cmd/Ctrl+K anywhere, "/" when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpenFresh((o) => !o);
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !isEditableTarget(e.target)) {
        e.preventDefault();
        setOpenFresh(true);
      }
    };
    const onOpen = () => setOpenFresh(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
    };
  }, [setOpenFresh]);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpenFresh(true)}
        aria-label="Search (Ctrl+K)"
        aria-keyshortcuts="Control+K Meta+K"
        className="hidden lg:inline-flex h-9 w-48 justify-between gap-2 text-muted-foreground font-normal"
      >
        <span className="inline-flex items-center gap-2">
          <Search className="h-4 w-4" aria-hidden="true" />
          Search…
        </span>
        <Kbd>⌘K</Kbd>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setOpenFresh(true)}
        aria-label="Search"
        className="lg:hidden"
      >
        <Search className="h-5 w-5" aria-hidden="true" />
      </Button>

      {requested && (
        <CommandPaletteDialog
          open={open}
          setOpen={setOpen}
          onOpenChange={setOpenFresh}
          query={query}
          setQuery={setQuery}
        />
      )}
    </>
  );
}

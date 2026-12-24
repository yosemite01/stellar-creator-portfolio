'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Briefcase,
  Clock,
  FileText,
  Moon,
  Search,
  User,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { Kbd } from '@/components/ui/kbd';
import { Button } from '@/components/ui/button';
import {
  groupPaletteItems,
  pushRecent,
  rankPaletteItems,
  readRecent,
  type PaletteGroup,
  type PaletteItem,
} from '@/lib/search/palette';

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

const GROUP_ICON: Record<PaletteGroup, typeof User> = {
  Recent: Clock,
  Actions: Zap,
  Pages: FileText,
  Creators: User,
  Bounties: Briefcase,
};

/** Load creators and bounties lazily so the seed data stays out of the header chunk. */
async function loadDataItems(): Promise<PaletteItem[]> {
  const { creators, bounties, formatBudget } = await import('@/lib/services/creators-data');
  return [
    ...creators.map<PaletteItem>((c) => ({
      id: `creator:${c.id}`,
      group: 'Creators',
      title: c.name,
      subtitle: `${c.title} · ${c.discipline}`,
      keywords: c.skills,
      href: `/creators/${c.id}`,
    })),
    ...bounties
      .filter((b) => b.status !== 'cancelled')
      .map<PaletteItem>((b) => ({
        id: `bounty:${b.id}`,
        group: 'Bounties',
        title: b.title,
        subtitle: `${formatBudget(b.budget, b.currency)} · ${b.category}`,
        keywords: [...b.tags, ...b.requiredSkills],
        href: `/bounties/${b.id}`,
      })),
  ];
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function CommandPalette() {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [dataItems, setDataItems] = useState<PaletteItem[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);

  // Every open starts from an empty query.
  const setOpenFresh = useCallback((next: boolean | ((o: boolean) => boolean)) => {
    setQuery('');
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

  useEffect(() => {
    if (!open) return;
    setRecentIds(readRecent(typeof window !== 'undefined' ? window.localStorage : undefined));
    if (dataItems.length === 0) {
      let cancelled = false;
      loadDataItems().then((items) => {
        if (!cancelled) setDataItems(items);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [open, dataItems.length]);

  const allItems = useMemo(() => [...ACTION_ITEMS, ...PAGE_ITEMS, ...dataItems], [dataItems]);

  const visible = useMemo(() => {
    if (query.trim()) return rankPaletteItems(allItems, query);
    const byId = new Map(allItems.map((i) => [i.id, i]));
    const recent = recentIds
      .map((id) => byId.get(id))
      .filter((i): i is PaletteItem => Boolean(i))
      .map((i) => ({ ...i, group: 'Recent' as const, score: 0 }));
    const recentSet = new Set(recentIds);
    const defaults = [...ACTION_ITEMS, ...PAGE_ITEMS.slice(0, 6)].filter((i) => !recentSet.has(i.id));
    return [...recent, ...rankPaletteItems(defaults, '')];
  }, [allItems, query, recentIds]);

  const groups = groupPaletteItems(visible);

  const run = useCallback(
    (item: PaletteItem) => {
      setRecentIds(pushRecent(window.localStorage, item.id));
      setOpen(false);
      if (item.id === 'action:theme') {
        setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
      } else if (item.id === 'action:wallet') {
        window.dispatchEvent(new CustomEvent(OPEN_WALLET_EVENT));
      } else if (item.href) {
        router.push(item.href);
      }
    },
    [router, resolvedTheme, setTheme],
  );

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

      <CommandDialog
        open={open}
        onOpenChange={setOpenFresh}
        title="Search Tamgora"
        description="Jump to creators, bounties, pages and actions"
        shouldFilter={false}
      >
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search creators, bounties, pages…"
          aria-label="Search creators, bounties, pages and actions"
        />
        {/* Ranking is ours (rankPaletteItems); cmdk only handles keyboard nav. */}
        <CommandList className="max-h-[min(420px,60vh)]">
          <CommandEmpty>No results for “{query}”.</CommandEmpty>
          {groups.map(([group, items], gi) => {
            const Icon = GROUP_ICON[group];
            return (
              <div key={group}>
                {gi > 0 && <CommandSeparator />}
                <CommandGroup heading={group}>
                  {items.map((item) => (
                    <CommandItem
                      key={`${group}:${item.id}`}
                      value={`${group}:${item.id}`}
                      onSelect={() => run(item)}
                    >
                      {item.id === 'action:theme' ? (
                        <Moon aria-hidden="true" />
                      ) : item.id === 'action:wallet' ? (
                        <Wallet aria-hidden="true" />
                      ) : (
                        <Icon aria-hidden="true" />
                      )}
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate">{item.title}</span>
                        {item.subtitle && (
                          <span className="truncate text-xs text-muted-foreground">{item.subtitle}</span>
                        )}
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </div>
            );
          })}
        </CommandList>
        <div className="hidden sm:flex items-center gap-3 border-t px-3 py-2 text-xs text-muted-foreground">
          <span><Kbd>↑</Kbd> <Kbd>↓</Kbd> navigate</span>
          <span><Kbd>↵</Kbd> open</span>
          <span><Kbd>esc</Kbd> close</span>
        </div>
      </CommandDialog>
    </>
  );
}

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { Briefcase, Clock, FileText, Moon, User, Wallet, Zap } from 'lucide-react';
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
import {
  groupPaletteItems,
  pushRecent,
  rankPaletteItems,
  readRecent,
  type PaletteGroup,
  type PaletteItem,
} from '@/lib/search/palette';
import { ACTION_ITEMS, OPEN_WALLET_EVENT, PAGE_ITEMS } from './command-palette';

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

interface CommandPaletteDialogProps {
  open: boolean;
  setOpen: (open: boolean) => void;
  onOpenChange: (open: boolean) => void;
  query: string;
  setQuery: (query: string) => void;
}

/**
 * The palette dialog itself (cmdk, Radix dialog, result ranking). Loaded on
 * first open by CommandPalette so none of it is in the shared header bundle.
 */
export function CommandPaletteDialog({ open, setOpen, onOpenChange, query, setQuery }: CommandPaletteDialogProps) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [dataItems, setDataItems] = useState<PaletteItem[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);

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
    [router, resolvedTheme, setTheme, setOpen],
  );

  return (
      <CommandDialog
        open={open}
        onOpenChange={onOpenChange}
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
  );
}

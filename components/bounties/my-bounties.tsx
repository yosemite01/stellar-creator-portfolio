'use client';

import { useState } from 'react';
import Link from '@/components/ui/link';
import { ChevronDown, Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ApplicationsReview } from '@/components/bounties/applications-review';
import { trpc } from '@/lib/trpc-client';
import { formatBudget } from '@/lib/services/creators-data';
import { cn } from '@/lib/utils';

const STATUS_STYLE: Record<string, string> = {
  OPEN: 'bg-primary/10 text-primary',
  IN_PROGRESS: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  COMPLETED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  CANCELLED: 'bg-muted text-muted-foreground',
};

/**
 * Bounties the signed-in user posted, each expandable into its applicant
 * review panel. Open bounties start expanded since they need decisions.
 */
export function MyBounties() {
  const query = trpc.bounties.myBounties.useQuery({ take: 50 });
  const [open, setOpen] = useState<Record<string, boolean>>({});

  if (query.isLoading) {
    return (
      <p role="status" className="flex items-center gap-2 py-12 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading your bounties…
      </p>
    );
  }

  if (query.error) {
    const unauthorized = query.error.data?.code === 'UNAUTHORIZED';
    return (
      <div role="alert" className="rounded-xl border border-dashed border-border p-10 text-center">
        <p className="mb-4">{unauthorized ? 'Sign in to manage the bounties you posted.' : 'Could not load your bounties.'}</p>
        {unauthorized ? (
          <Button asChild>
            <Link href="/auth/login?callbackUrl=/dashboard/bounties">Sign in</Link>
          </Button>
        ) : (
          <Button variant="outline" onClick={() => void query.refetch()}>Try again</Button>
        )}
      </div>
    );
  }

  const bounties = query.data?.bounties ?? [];
  if (bounties.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-10 text-center">
        <p className="mb-1 font-medium">You haven&apos;t posted any bounties yet</p>
        <p className="mb-4 text-sm text-muted-foreground">Post a bounty to start receiving proposals from creators.</p>
        <Button asChild variant="outline">
          <Link href="/bounties"><Plus className="mr-1 h-4 w-4" aria-hidden="true" /> Explore the marketplace</Link>
        </Button>
      </div>
    );
  }

  return (
    <ul className="space-y-4">
      {bounties.map((b) => {
        const expanded = open[b.id] ?? b.status === 'OPEN';
        const panelId = `bounty-panel-${b.id}`;
        return (
          <li key={b.id} className="rounded-xl border border-border bg-card">
            <button
              type="button"
              onClick={() => setOpen((o) => ({ ...o, [b.id]: !expanded }))}
              aria-expanded={expanded}
              aria-controls={panelId}
              className="flex w-full items-center justify-between gap-3 p-5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold">{b.title}</p>
                <p className="text-sm text-muted-foreground">
                  {formatBudget(b.budget, 'USD')}
                  {b.deadline ? ` · due ${new Date(b.deadline).toLocaleDateString()}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', STATUS_STYLE[b.status] ?? STATUS_STYLE.CANCELLED)}>
                  {b.status.replace('_', ' ').toLowerCase()}
                </span>
                <ChevronDown className={cn('h-4 w-4 transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
              </div>
            </button>
            {expanded && (
              <div id={panelId} className="border-t border-border p-5">
                <ApplicationsReview bountyId={b.id} bountyBudget={b.budget} ownerOnly={false} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

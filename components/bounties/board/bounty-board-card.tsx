'use client';

import Link from '@/components/ui/link';
import { CalendarClock, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatBudget } from '@/lib/services/creators-data';
import type { BoardBounty } from '@/lib/bounties/board';
import { cn } from '@/lib/utils';

const DIFFICULTY_STYLE: Record<string, string> = {
  beginner: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  intermediate: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  advanced: 'bg-orange-500/10 text-orange-700 dark:text-orange-400',
  expert: 'bg-red-500/10 text-red-700 dark:text-red-400',
};

/** "Due in 3 days", "Due today", "Closed". `now` is injectable for tests. */
export function formatDue(deadline: number | null, now = Date.now()): string | null {
  if (deadline === null) return null;
  const days = Math.ceil((deadline - now) / 86_400_000);
  if (days < 0) return 'Closed';
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due in ${days} days`;
}

interface Props {
  bounty: BoardBounty;
  onApply: (bounty: BoardBounty) => void;
  /** Skills to highlight (the viewer's own). */
  highlightSkills?: string[];
}

export function BountyBoardCard({ bounty, onApply, highlightSkills = [] }: Props) {
  const due = formatDue(bounty.deadline);
  const mine = new Set(highlightSkills.map((s) => s.toLowerCase()));
  const chips = Array.from(new Set([...bounty.skills, ...bounty.tags])).slice(0, 4);
  const urgent = bounty.deadline !== null && bounty.deadline - Date.now() < 3 * 86_400_000;
  const canApply = bounty.status === 'open';

  return (
    <article
      aria-labelledby={`bounty-${bounty.id}-title`}
      className="group relative flex flex-col gap-4 rounded-xl border border-border bg-card p-6 transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-ring"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={`bounty-${bounty.id}-title`} className="font-semibold text-foreground">
            <Link href={`/bounties/${bounty.id}`} className="hover:text-primary focus:outline-none">
              {bounty.title}
            </Link>
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{bounty.category}</p>
        </div>
        <span className="shrink-0 text-lg font-bold text-foreground">
          {formatBudget(bounty.budget, bounty.currency)}
        </span>
      </div>

      <p className="line-clamp-2 text-sm text-muted-foreground">{bounty.description}</p>

      <div className="flex flex-wrap gap-2">
        <span
          className={cn(
            'rounded-full px-2 py-0.5 text-xs font-medium capitalize',
            DIFFICULTY_STYLE[bounty.difficulty] ?? 'bg-muted text-muted-foreground',
          )}
        >
          {bounty.difficulty}
        </span>
        {bounty.status !== 'open' && (
          <span className="rounded-full bg-blue-500/10 px-2 py-0.5 text-xs font-medium capitalize text-blue-700 dark:text-blue-400">
            {bounty.status.replace(/-/g, ' ')}
          </span>
        )}
        {chips.map((tag) => (
          <span
            key={tag}
            className={cn(
              'rounded-full px-2 py-0.5 text-xs',
              mine.has(tag.toLowerCase())
                ? 'bg-primary/15 text-primary font-medium'
                : 'bg-muted text-muted-foreground',
            )}
          >
            {tag}
          </span>
        ))}
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 pt-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {bounty.applicants !== undefined && (
            <span className="inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              {bounty.applicants} applicants
            </span>
          )}
          {due && (
            <span className={cn('inline-flex items-center gap-1', urgent && 'font-medium text-orange-600 dark:text-orange-400')}>
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              {due}
            </span>
          )}
        </div>
        {canApply ? (
          <Button size="sm" onClick={() => onApply(bounty)} aria-label={`Apply to ${bounty.title}`}>
            Apply Now
          </Button>
        ) : (
          <Button size="sm" variant="outline" asChild>
            <Link href={`/bounties/${bounty.id}`} aria-label={`View progress of ${bounty.title}`}>
              View progress
            </Link>
          </Button>
        )}
      </div>
    </article>
  );
}

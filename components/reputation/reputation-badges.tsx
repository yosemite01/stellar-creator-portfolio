'use client';

import { useEffect, useState } from 'react';
import { Award, BadgeCheck, Briefcase, Heart, Lock, Medal, Star, TrendingUp, Zap } from 'lucide-react';
import type { Creator } from '@/lib/services/creators-data';
import {
  computeBadges,
  computeReputationScore,
  nextBadge,
  type BadgeId,
  type BadgeTone,
  type ReputationBadge,
} from '@/lib/reputation/badges';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { fetchServerReputation, SERVER_TIER_LABEL, type ServerReputation } from '@/lib/reputation/reputation-client';
import { cn } from '@/lib/utils';

const ICONS: Record<BadgeId, typeof Star> = {
  verified: BadgeCheck,
  'top-rated': Star,
  responsive: Zap,
  certified: Award,
  'rising-star': TrendingUp,
  veteran: Medal,
  prolific: Briefcase,
  'client-favorite': Heart,
};

const TONES: Record<BadgeTone, string> = {
  blue: 'bg-blue-500/10 text-blue-700 border-blue-500/30 dark:text-blue-300',
  amber: 'bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-300',
  sky: 'bg-sky-500/10 text-sky-700 border-sky-500/30 dark:text-sky-300',
  violet: 'bg-violet-500/10 text-violet-700 border-violet-500/30 dark:text-violet-300',
  emerald: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-300',
  slate: 'bg-slate-500/10 text-slate-700 border-slate-500/30 dark:text-slate-300',
  rose: 'bg-rose-500/10 text-rose-700 border-rose-500/30 dark:text-rose-300',
  indigo: 'bg-indigo-500/10 text-indigo-700 border-indigo-500/30 dark:text-indigo-300',
};

type CreatorRep = Pick<Creator, 'verification' | 'rating' | 'reviewCount' | 'responseTime' | 'stats'>;

function BadgeChip({ badge, compact }: { badge: ReputationBadge; compact?: boolean }) {
  const Icon = ICONS[badge.id];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <li
          tabIndex={0}
          aria-label={`${badge.label}: ${badge.description}`}
          className={cn(
            'inline-flex items-center gap-1 rounded-full border font-medium focus:outline-none focus:ring-2 focus:ring-ring',
            compact ? 'p-1' : 'px-2.5 py-1 text-xs',
            TONES[badge.tone],
          )}
        >
          <Icon className={compact ? 'h-3.5 w-3.5' : 'h-3.5 w-3.5'} aria-hidden="true" />
          {!compact && badge.label}
        </li>
      </TooltipTrigger>
      <TooltipContent>
        <p className="font-medium">{badge.label}</p>
        <p className="text-xs opacity-80">{badge.description}</p>
        {badge.source === 'awarded' && <p className="text-xs opacity-60">Awarded by Tamgora</p>}
      </TooltipContent>
    </Tooltip>
  );
}

/** Row of earned badges. `compact` shows icons only (cards, search results). */
export function ReputationBadges({
  creator,
  compact = false,
  max,
  className,
}: {
  creator: CreatorRep;
  compact?: boolean;
  max?: number;
  className?: string;
}) {
  const earned = computeBadges(creator).filter((b) => b.earned);
  if (earned.length === 0) return null;
  const shown = max ? earned.slice(0, max) : earned;
  const hidden = earned.length - shown.length;
  return (
    <TooltipProvider delayDuration={150}>
      <ul aria-label="Reputation badges" className={cn('flex flex-wrap items-center gap-1.5', className)}>
        {shown.map((b) => (
          <BadgeChip key={b.id} badge={b} compact={compact} />
        ))}
        {hidden > 0 && (
          <li className="text-xs text-muted-foreground" aria-label={`${hidden} more badges`}>
            +{hidden}
          </li>
        )}
      </ul>
    </TooltipProvider>
  );
}

const TIER_STYLE: Record<string, string> = {
  Platinum: 'text-indigo-500',
  Gold: 'text-amber-500',
  Silver: 'text-slate-400',
  Bronze: 'text-orange-600',
  New: 'text-muted-foreground',
  Top: 'text-indigo-500',
  Trusted: 'text-amber-500',
  Rising: 'text-emerald-500',
};

/**
 * Profile reputation card: score ring with tier, score breakdown, earned
 * badges and locked badges with progress toward earning them.
 */
export function ReputationPanel({ creator, creatorId }: { creator: CreatorRep; creatorId?: string }) {
  const [server, setServer] = useState<ServerReputation | null>(null);

  // Prefer the platform's ledger-backed score when this creator exists in
  // the database; seed/demo profiles keep the locally derived estimate.
  useEffect(() => {
    if (!creatorId) return;
    let cancelled = false;
    fetchServerReputation(creatorId).then((r) => {
      if (!cancelled) setServer(r);
    });
    return () => {
      cancelled = true;
    };
  }, [creatorId]);

  const local = computeReputationScore(creator);
  const score = server ? server.score : local.score;
  const tier = server ? SERVER_TIER_LABEL[server.tier] ?? 'New' : local.tier;
  const breakdown = server
    ? [
        { label: 'Quality', points: Math.round(server.components.quality * 100), max: 100 },
        { label: 'Volume', points: Math.round(server.components.volume * 100), max: 100 },
        { label: 'Reliability', points: Math.round(server.components.reliability * 100), max: 100 },
        { label: 'Bounties completed', points: server.completedBounties, max: server.completedBounties },
        { label: 'Disputes lost', points: server.disputesLost, max: server.disputesTotal },
      ]
    : local.breakdown;
  const badges = computeBadges(creator);
  const locked = badges.filter((b) => !b.earned);
  const next = nextBadge(creator);
  const r = 34;
  const circumference = 2 * Math.PI * r;

  return (
    <section aria-labelledby="reputation-heading" className="rounded-xl border border-border bg-card p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="reputation-heading" className="text-lg font-semibold">Reputation</h2>
        <span className="text-xs text-muted-foreground">
          {server
            ? `Platform score from completed bounties, reviews and disputes${server.computedAt ? ` · updated ${new Date(server.computedAt).toLocaleDateString()}` : ''}`
            : 'Estimated from profile stats'}
        </span>
      </div>
      <div className="flex flex-col gap-6 sm:flex-row">
        <div className="flex shrink-0 flex-col items-center gap-1">
          <svg width="88" height="88" viewBox="0 0 88 88" role="img" aria-label={`Reputation score ${score} out of 100, ${tier} tier`}>
            <circle cx="44" cy="44" r={r} fill="none" strokeWidth="8" className="stroke-muted" />
            <circle
              cx="44"
              cy="44"
              r={r}
              fill="none"
              strokeWidth="8"
              strokeLinecap="round"
              stroke="currentColor"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - score / 100)}
              transform="rotate(-90 44 44)"
              className={TIER_STYLE[tier]}
            />
            <text x="44" y="50" textAnchor="middle" className="fill-foreground text-xl font-bold">
              {score}
            </text>
          </svg>
          <span className={cn('text-sm font-semibold', TIER_STYLE[tier])}>{tier}</span>
        </div>

        <div className="min-w-0 flex-1 space-y-4">
          <dl className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
            {breakdown.map((b) => (
              <div key={b.label} className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">{b.label}</dt>
                <dd className="font-medium tabular-nums">
                  {b.points}<span className="text-muted-foreground">/{b.max}</span>
                </dd>
              </div>
            ))}
          </dl>

          <ReputationBadges creator={creator} />

          {locked.length > 0 && (
            <details className="group">
              <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
                {locked.length} badge{locked.length === 1 ? '' : 's'} still to earn
                {next ? ` · next: ${next.label} (${next.remaining})` : ''}
              </summary>
              <ul className="mt-3 space-y-2">
                {locked.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 text-sm">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="w-28 shrink-0">{b.label}</span>
                    <div
                      role="progressbar"
                      aria-label={`${b.label} progress`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(b.progress * 100)}
                      className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                    >
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(b.progress * 100)}%` }} />
                    </div>
                    <span className="w-32 shrink-0 text-right text-xs text-muted-foreground">{b.remaining}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}

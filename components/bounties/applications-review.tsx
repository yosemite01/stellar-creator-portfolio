'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from '@/components/ui/link';
import { CheckCircle2, Clock, Loader2, RefreshCw, Star, Users, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ApplicationsApiError,
  applyReviewResult,
  createApplicationsClient,
  sortApplications,
  type ApplicationSort,
  type ApplicationsClient,
  type BountyApplicationView,
} from '@/lib/bounties/applications-client';
import { formatBudget } from '@/lib/services/creators-data';
import { cn } from '@/lib/utils';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; items: BountyApplicationView[] }
  | { kind: 'hidden' }
  | { kind: 'error'; message: string };

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  ACCEPTED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  REJECTED: 'bg-muted text-muted-foreground',
  WITHDRAWN: 'bg-muted text-muted-foreground',
};

const SORT_LABEL: Record<ApplicationSort, string> = {
  reputation: 'Best reputation',
  'budget-asc': 'Lowest budget',
  timeline: 'Fastest delivery',
  newest: 'Newest',
};

interface Props {
  bountyId: string;
  bountyBudget?: number;
  client?: ApplicationsClient;
  /** Render nothing (instead of an error) when the viewer isn't the owner. */
  ownerOnly?: boolean;
}

/**
 * Owner's view of a bounty's applicants: reputation, proposal, budget and
 * timeline side by side, with accept (opens escrow) and reject actions.
 */
export function ApplicationsReview({ bountyId, bountyBudget, client: injected, ownerOnly = true }: Props) {
  const client = useMemo(() => injected ?? createApplicationsClient(), [injected]);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [sort, setSort] = useState<ApplicationSort>('reputation');
  const [confirming, setConfirming] = useState<BountyApplicationView | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [escrowId, setEscrowId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const { applications } = await client.list(bountyId);
      setState({ kind: 'ready', items: applications });
    } catch (e) {
      const status = e instanceof ApplicationsApiError ? e.status : 0;
      if (ownerOnly && (status === 401 || status === 403 || status === 404)) setState({ kind: 'hidden' });
      else setState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not load applications.' });
    }
  }, [client, bountyId, ownerOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.kind === 'hidden') return null;

  const act = async (application: BountyApplicationView, action: 'accept' | 'reject') => {
    if (state.kind !== 'ready') return;
    setBusyId(application.id);
    setActionError(null);
    try {
      const result = await client.review(bountyId, application.id, action);
      setState({ kind: 'ready', items: applyReviewResult(state.items, result) });
      if (result.escrowId) setEscrowId(result.escrowId);
      setConfirming(null);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not update the application.');
    } finally {
      setBusyId(null);
    }
  };

  const items = state.kind === 'ready' ? sortApplications(state.items, sort) : [];
  const pending = items.filter((a) => a.status === 'PENDING').length;
  const accepted = items.some((a) => a.status === 'ACCEPTED');

  return (
    <section aria-labelledby={`apps-${bountyId}`} className="space-y-4 rounded-xl border border-border bg-card p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`apps-${bountyId}`} className="flex items-center gap-2 text-lg font-semibold">
          <Users className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          Applications
          {state.kind === 'ready' && (
            <span className="text-sm font-normal text-muted-foreground">
              {items.length} total · {pending} pending
            </span>
          )}
        </h2>
        {state.kind === 'ready' && items.length > 1 && (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Sort</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as ApplicationSort)}
              className="h-8 rounded-md border border-input bg-background px-2 text-sm"
            >
              {(Object.keys(SORT_LABEL) as ApplicationSort[]).map((s) => (
                <option key={s} value={s}>{SORT_LABEL[s]}</option>
              ))}
            </select>
          </label>
        )}
      </header>

      {escrowId && (
        <p role="status" className="rounded-md bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          Applicant accepted and escrow opened.{' '}
          <Link href={`/dashboard/escrows?escrow=${encodeURIComponent(escrowId)}`} className="font-medium underline">
            Plan milestones
          </Link>
        </p>
      )}

      {state.kind === 'loading' && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading applications…
        </p>
      )}

      {state.kind === 'error' && (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm text-destructive">
          {state.message}
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Retry
          </Button>
        </div>
      )}

      {state.kind === 'ready' && items.length === 0 && (
        <p className="text-sm text-muted-foreground">No applications yet. Share the bounty to reach more creators.</p>
      )}

      {items.length > 0 && (
        <ul className="divide-y divide-border">
          {items.map((a) => {
            const rep = a.applicant.reputation;
            const overBudget = bountyBudget !== undefined && a.proposedBudget > bountyBudget;
            return (
              <li key={a.id} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {a.applicant.creatorId ? (
                        <Link href={`/creators/${a.applicant.creatorId}`} className="hover:text-primary">
                          {a.applicant.name ?? 'Unnamed creator'}
                        </Link>
                      ) : (
                        a.applicant.name ?? 'Unnamed creator'
                      )}
                      {a.team && <span className="ml-2 text-xs text-muted-foreground">with team {a.team.name}</span>}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                      {a.applicant.discipline && <span>{a.applicant.discipline}</span>}
                      {rep ? (
                        <span className="inline-flex items-center gap-1">
                          <Star className="h-3 w-3 fill-amber-500 text-amber-500" aria-hidden="true" />
                          Reputation {rep.score} ({rep.tier}) · {rep.completedBounties} completed
                        </span>
                      ) : (
                        <span>New creator</span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <span className={cn('font-semibold tabular-nums', overBudget && 'text-orange-600 dark:text-orange-400')} title={overBudget ? 'Above your posted budget' : undefined}>
                      {formatBudget(a.proposedBudget, 'USD')}
                    </span>
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {a.timeline}d
                    </span>
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium capitalize', STATUS_STYLE[a.status] ?? STATUS_STYLE.REJECTED)}>
                      {a.status.toLowerCase()}
                    </span>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-line text-sm text-foreground/90 line-clamp-4">{a.proposal}</p>
                {a.status === 'PENDING' && !accepted && (
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" onClick={() => setConfirming(a)} disabled={busyId !== null}>
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void act(a, 'reject')}
                      disabled={busyId !== null}
                      aria-label={`Reject ${a.applicant.name ?? 'application'}`}
                    >
                      {busyId === a.id ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <XCircle className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                      Reject
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {actionError && !confirming && (
        <p role="alert" className="text-sm text-destructive">{actionError}</p>
      )}

      <Dialog open={confirming !== null} onOpenChange={(o) => !o && busyId === null && setConfirming(null)}>
        <DialogContent>
          {confirming && (
            <>
              <DialogHeader>
                <DialogTitle>Accept {confirming.applicant.name ?? 'this applicant'}?</DialogTitle>
                <DialogDescription>
                  This opens an escrow for {formatBudget(confirming.proposedBudget, 'USD')} and moves the bounty to in
                  progress. {pending > 1 ? `The other ${pending - 1} pending application${pending - 1 === 1 ? '' : 's'} will be declined automatically.` : ''}
                </DialogDescription>
              </DialogHeader>
              {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
              <DialogFooter>
                <Button variant="outline" onClick={() => setConfirming(null)} disabled={busyId !== null}>Cancel</Button>
                <Button onClick={() => void act(confirming, 'accept')} disabled={busyId !== null} aria-busy={busyId !== null}>
                  {busyId && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
                  Accept and open escrow
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

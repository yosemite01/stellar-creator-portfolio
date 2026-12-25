'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from '@/components/ui/link';
import { Loader2, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EscrowMilestoneBoard } from '@/components/escrow/escrow-milestone-board';
import {
  createEscrowClient,
  EscrowApiError,
  summarizeMilestones,
  type EscrowClient,
  type EscrowListItem,
  type EscrowRole,
} from '@/lib/escrow/milestones-client';
import { formatBudget } from '@/lib/services/creators-data';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; items: EscrowListItem[] }
  | { kind: 'signed-out' }
  | { kind: 'unavailable' }
  | { kind: 'error'; message: string };

type RoleFilter = 'all' | EscrowRole;

/**
 * Every escrow the signed-in user is a party to, with a milestone tracker
 * for each. Needs-attention escrows (something to submit, release or
 * resolve) are listed first.
 */
export function EscrowDashboard({ client: injected }: { client?: EscrowClient }) {
  const client = useMemo(() => injected ?? createEscrowClient(), [injected]);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [role, setRole] = useState<RoleFilter>('all');
  // Notifications link to /dashboard/escrows?escrow=<id>.
  const [focusId, setFocusId] = useState<string | null>(null);

  useEffect(() => {
    setFocusId(new URLSearchParams(window.location.search).get('escrow'));
  }, []);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const { escrows } = await client.list(50);
      setState({ kind: 'ready', items: escrows });
    } catch (e) {
      if (e instanceof EscrowApiError && e.status === 401) setState({ kind: 'signed-out' });
      else if (e instanceof EscrowApiError && e.status === 404) setState({ kind: 'unavailable' });
      else setState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not load escrows.' });
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const ready = state.kind === 'ready';
  useEffect(() => {
    if (!ready || !focusId) return;
    const el = document.getElementById(`escrow-${focusId}`);
    if (el) {
      el.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      el.focus?.();
    }
  }, [ready, focusId]);

  if (state.kind === 'loading') {
    return (
      <div role="status" className="flex items-center gap-2 py-16 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading your escrows…
      </div>
    );
  }
  if (state.kind === 'signed-out') {
    return (
      <div className="rounded-xl border border-dashed border-border p-10 text-center">
        <LockKeyhole className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <p className="mb-4 font-medium">Sign in to see your escrows.</p>
        <Button asChild>
          <Link href="/auth/login?callbackUrl=/dashboard/escrows">Sign in</Link>
        </Button>
      </div>
    );
  }
  if (state.kind === 'unavailable') {
    return (
      <div className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
        Milestone escrows aren&apos;t available on this deployment yet.
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-6">
        <p className="mb-3 text-sm text-destructive">{state.message}</p>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Try again
        </Button>
      </div>
    );
  }

  const items = state.items;
  const update = (index: number, next: EscrowListItem) =>
    setState({ kind: 'ready', items: items.map((it, i) => (i === index ? next : it)) });

  const needsAttention = (it: EscrowListItem) =>
    it.escrow.status === 'active' &&
    it.milestones.some((m) =>
      it.role === 'client' ? m.status === 'submitted' : m.status === 'pending',
    );

  const visible = items
    .map((it, index) => ({ it, index }))
    .filter(({ it }) => role === 'all' || it.role === role)
    .sort(
      (a, b) =>
        Number(b.it.escrow.id === focusId) - Number(a.it.escrow.id === focusId) ||
        Number(needsAttention(b.it)) - Number(needsAttention(a.it)),
    );

  const held = items.reduce((s, it) => s + it.escrow.heldAmount, 0);
  const released = items.reduce((s, it) => s + summarizeMilestones(it.milestones, it.escrow.amount).released, 0);
  const attention = items.filter(needsAttention).length;

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-10 text-center">
        <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <p className="mb-1 font-medium">No escrows yet</p>
        <p className="mb-4 text-sm text-muted-foreground">
          When you fund a bounty or are hired for one, its escrow and milestones show up here.
        </p>
        <Button asChild variant="outline">
          <Link href="/bounties">Browse bounties</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: 'Held in escrow', value: formatBudget(held, 'USD') },
          { label: 'Released so far', value: formatBudget(released, 'USD') },
          { label: 'Need your attention', value: String(attention) },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-card p-4">
            <dt className="text-xs text-muted-foreground">{s.label}</dt>
            <dd className="text-2xl font-bold tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>

      <div role="radiogroup" aria-label="Show escrows where I am" className="flex gap-2">
        {(['all', 'client', 'creator'] as RoleFilter[]).map((r) => (
          <Button
            key={r}
            size="sm"
            role="radio"
            aria-checked={role === r}
            variant={role === r ? 'default' : 'outline'}
            onClick={() => setRole(r)}
            className="capitalize"
          >
            {r === 'all' ? 'All' : r === 'client' ? 'As client' : 'As creator'}
          </Button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">No escrows in this view.</p>
      ) : (
        visible.map(({ it, index }) => (
          <EscrowMilestoneBoard
            key={it.escrow.id}
            data={it}
            role={it.role}
            client={client}
            title={needsAttention(it) ? 'Needs your attention' : `Escrow ${it.escrow.id.slice(0, 8)}`}
            highlighted={it.escrow.id === focusId}
            onChange={(next) => update(index, { ...it, ...next })}
          />
        ))
      )}
    </div>
  );
}

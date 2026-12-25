'use client';

import { useState } from 'react';
import Link from '@/components/ui/link';
import { AlertTriangle, CheckCircle2, Circle, Clock, Gavel, ListOrdered, Loader2, RotateCcw, Send, Split } from 'lucide-react';
import { MilestonePlanEditor } from '@/components/escrow/milestone-plan-editor';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  allowedActions,
  canPlan,
  DISPUTE_REASON_MAX,
  EscrowApiError,
  summarizeMilestones,
  SUBMIT_NOTE_MAX,
  validateDisputeReason,
  type EscrowClient,
  type EscrowMilestone,
  type EscrowRole,
  type EscrowWithMilestones,
  type MilestoneAction,
  type MilestoneStatus,
} from '@/lib/escrow/milestones-client';
import { formatBudget } from '@/lib/services/creators-data';
import { cn } from '@/lib/utils';

const STATUS: Record<MilestoneStatus, { label: string; className: string; icon: typeof Circle }> = {
  pending: { label: 'Pending', className: 'text-muted-foreground bg-muted', icon: Circle },
  submitted: { label: 'In review', className: 'text-amber-700 bg-amber-500/15 dark:text-amber-300', icon: Clock },
  released: { label: 'Released', className: 'text-emerald-700 bg-emerald-500/15 dark:text-emerald-300', icon: CheckCircle2 },
  disputed: { label: 'Disputed', className: 'text-red-700 bg-red-500/15 dark:text-red-300', icon: AlertTriangle },
  refunded: { label: 'Refunded', className: 'text-slate-700 bg-slate-500/15 dark:text-slate-300', icon: RotateCcw },
  split: { label: 'Split', className: 'text-violet-700 bg-violet-500/15 dark:text-violet-300', icon: Split },
};

const money = (n: number) => formatBudget(n, 'USD');

/** Stacked bar: released | in review | disputed | refunded | pending. */
export function EscrowFundsBar({ milestones, total }: { milestones: EscrowMilestone[]; total: number }) {
  const t = summarizeMilestones(milestones, total);
  const segments = [
    { key: 'Released', value: t.released, className: 'bg-emerald-500' },
    { key: 'In review', value: t.inReview, className: 'bg-amber-500' },
    { key: 'Disputed', value: t.disputed, className: 'bg-red-500' },
    { key: 'Refunded', value: t.refunded, className: 'bg-slate-400' },
    { key: 'Held', value: t.pending, className: 'bg-muted-foreground/30' },
  ];
  return (
    <div>
      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${t.percentReleased}% released: ${segments.map((s) => `${s.key} ${money(s.value)}`).join(', ')}`}
      >
        {segments.map((s) =>
          s.value > 0 && t.total > 0 ? (
            <div key={s.key} className={s.className} style={{ width: `${(s.value / t.total) * 100}%` }} />
          ) : null,
        )}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
        {segments.map((s) => (
          <div key={s.key} className="flex items-center gap-2">
            <span aria-hidden="true" className={cn('h-2.5 w-2.5 rounded-full', s.className)} />
            <dt className="text-muted-foreground">{s.key}</dt>
            <dd className="ml-auto font-medium tabular-nums sm:ml-0">{money(s.value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

type Pending = { action: MilestoneAction; milestone: EscrowMilestone } | null;

interface Props {
  data: EscrowWithMilestones;
  role: EscrowRole;
  client: EscrowClient;
  onChange: (next: EscrowWithMilestones) => void;
  title?: string;
  /** Highlight and scroll to this board (deep link from a notification). */
  highlighted?: boolean;
}

/**
 * Milestone tracker for one escrow: funds bar, ordered timeline, and the
 * submit / release / dispute actions the viewer's role allows. Every action
 * goes through a confirmation dialog and replaces local state with the
 * server's response, so the UI never drifts from the ledger.
 */
export function EscrowMilestoneBoard({ data, role, client, onChange, title, highlighted }: Props) {
  const { escrow } = data;
  const milestones = [...data.milestones].sort((a, b) => a.position - b.position);
  const totals = summarizeMilestones(milestones, escrow.amount);
  const [pending, setPending] = useState<Pending>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  const plannable = canPlan(data, role);

  const open = (action: MilestoneAction, milestone: EscrowMilestone) => {
    setPending({ action, milestone });
    setText('');
    setError(null);
  };

  const validation = pending?.action === 'dispute' ? validateDisputeReason(text) : null;

  const confirm = async () => {
    if (!pending) return;
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    setError(null);
    const { action, milestone } = pending;
    try {
      const next =
        action === 'submit'
          ? await client.submit(escrow.id, milestone.id, text)
          : action === 'release'
            ? await client.release(escrow.id, milestone.id)
            : await client.dispute(escrow.id, milestone.id, text);
      onChange({ escrow: next.escrow, milestones: next.milestones });
      setNotice(
        action === 'submit'
          ? `“${milestone.title}” submitted for review.`
          : action === 'release'
            ? `${money(milestone.amount)} released for “${milestone.title}”.`
            : `Dispute opened on “${milestone.title}”. Funds stay frozen until an admin resolves it.`,
      );
      setPending(null);
    } catch (e) {
      setError(e instanceof EscrowApiError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      id={`escrow-${escrow.id}`}
      tabIndex={-1}
      aria-label={title ?? 'Escrow milestones'}
      className={cn(
        'scroll-mt-24 space-y-5 rounded-xl border bg-card p-5',
        highlighted ? 'border-primary ring-2 ring-primary/40' : 'border-border',
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{title ?? 'Escrow milestones'}</h3>
          <p className="text-sm text-muted-foreground">
            {totals.settledCount} of {milestones.length} milestones settled · {money(escrow.amount)} in escrow ·{' '}
            <span className="capitalize">you are the {role === 'creator' ? 'creator' : 'client'}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium capitalize', escrow.status === 'active' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
            {escrow.status}
          </span>
          <Link href={`/bounties/${escrow.bountyId}`} className="text-xs text-primary hover:underline">
            View bounty
          </Link>
          {plannable && !planning && (
            <Button size="sm" variant="outline" onClick={() => setPlanning(true)}>
              <ListOrdered className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {milestones.length <= 1 ? 'Split into milestones' : 'Edit plan'}
            </Button>
          )}
        </div>
      </header>

      {planning && (
        <MilestonePlanEditor
          data={data}
          client={client}
          onCancel={() => setPlanning(false)}
          onSaved={(next) => {
            onChange(next);
            setPlanning(false);
            setNotice(`Plan saved: ${next.milestones.length} milestones.`);
          }}
        />
      )}

      <EscrowFundsBar milestones={milestones} total={escrow.amount} />

      {notice && (
        <p role="status" className="rounded-md bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </p>
      )}

      {milestones.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No milestones yet. {role === 'client' ? 'Split the escrow into milestones to release funds in stages.' : 'The client has not split this escrow into milestones yet.'}
        </p>
      ) : (
        <ol className="relative space-y-4 border-l border-border pl-6">
          {milestones.map((m, i) => {
            const cfg = STATUS[m.status];
            const Icon = cfg.icon;
            const actions = allowedActions(m, role, escrow.status);
            const isNext = totals.nextMilestone?.id === m.id;
            return (
              <li key={m.id} className="relative" aria-current={isNext ? 'step' : undefined}>
                <span className={cn('absolute -left-[33px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full ring-4 ring-card', cfg.className)}>
                  <Icon className="h-3 w-3" aria-hidden="true" />
                </span>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">
                      <span className="text-muted-foreground">{i + 1}.</span> {m.title}
                    </p>
                    {m.description && <p className="text-sm text-muted-foreground">{m.description}</p>}
                    {m.submissionNote && (
                      <p className="mt-1 rounded bg-muted px-2 py-1 text-xs">
                        <span className="font-medium">Submission note:</span> {m.submissionNote}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{money(m.amount)}</span>
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', cfg.className)}>{cfg.label}</span>
                  </div>
                </div>
                {actions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {actions.includes('submit') && (
                      <Button size="sm" onClick={() => open('submit', m)}>
                        <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Submit for review
                      </Button>
                    )}
                    {actions.includes('release') && (
                      <Button size="sm" onClick={() => open('release', m)}>
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Release {money(m.amount)}
                      </Button>
                    )}
                    {actions.includes('dispute') && (
                      <Button size="sm" variant="outline" onClick={() => open('dispute', m)}>
                        <Gavel className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Dispute
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <Dialog open={pending !== null} onOpenChange={(o) => !o && !busy && setPending(null)}>
        <DialogContent>
          {pending && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {pending.action === 'submit'
                    ? 'Submit milestone for review'
                    : pending.action === 'release'
                      ? `Release ${money(pending.milestone.amount)}?`
                      : 'Open a dispute'}
                </DialogTitle>
                <DialogDescription>
                  {pending.action === 'submit'
                    ? `Let the client know “${pending.milestone.title}” is ready. They can then release or dispute it.`
                    : pending.action === 'release'
                      ? `This pays ${money(pending.milestone.amount)} from escrow to the creator for “${pending.milestone.title}”. Released funds can't be clawed back.`
                      : `Disputing freezes “${pending.milestone.title}” (${money(pending.milestone.amount)}) until an admin reviews both sides. Explain what went wrong.`}
                </DialogDescription>
              </DialogHeader>

              {pending.action !== 'release' && (
                <div className="space-y-1.5">
                  <Label htmlFor="milestone-text">{pending.action === 'submit' ? 'Note to the client (optional)' : 'Reason'}</Label>
                  <Textarea
                    id="milestone-text"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    rows={4}
                    maxLength={pending.action === 'submit' ? SUBMIT_NOTE_MAX : DISPUTE_REASON_MAX}
                    aria-invalid={Boolean(error)}
                    aria-describedby="milestone-text-count"
                    placeholder={pending.action === 'submit' ? 'Links to deliverables, what changed…' : 'What was agreed, what was delivered, and what is missing'}
                  />
                  <p id="milestone-text-count" className="text-right text-xs text-muted-foreground">
                    {text.trim().length}/{pending.action === 'submit' ? SUBMIT_NOTE_MAX : DISPUTE_REASON_MAX}
                  </p>
                </div>
              )}

              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button
                  onClick={confirm}
                  disabled={busy || (pending.action === 'dispute' && Boolean(validation))}
                  variant={pending.action === 'dispute' ? 'destructive' : 'default'}
                  aria-busy={busy}
                >
                  {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
                  {pending.action === 'submit' ? 'Submit' : pending.action === 'release' ? 'Release funds' : 'Open dispute'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

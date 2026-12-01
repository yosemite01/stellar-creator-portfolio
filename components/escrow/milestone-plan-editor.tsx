'use client';

import { useId, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  checkPlan,
  EscrowApiError,
  PLAN_MAX_ITEMS,
  splitEvenly,
  type EscrowClient,
  type EscrowWithMilestones,
  type PlanItem,
} from '@/lib/escrow/milestones-client';
import { formatBudget } from '@/lib/services/creators-data';
import { cn } from '@/lib/utils';

interface Props {
  data: EscrowWithMilestones;
  client: EscrowClient;
  onSaved: (next: EscrowWithMilestones) => void;
  onCancel: () => void;
}

const money = (n: number) => formatBudget(n, 'USD');

/**
 * Lets the client split an escrow into staged milestones before work starts.
 * Validates exactly like the API (1–20 items, whole amounts summing to the
 * escrow total) and shows live allocation so the total always balances.
 */
export function MilestonePlanEditor({ data, client, onSaved, onCancel }: Props) {
  const ids = useId();
  const total = data.escrow.amount;
  const [items, setItems] = useState<PlanItem[]>(() =>
    [...data.milestones]
      .sort((a, b) => a.position - b.position)
      .map((m) => ({ title: m.title, description: m.description ?? '', amount: m.amount })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const check = checkPlan(items, total);

  const update = (i: number, patch: Partial<PlanItem>) =>
    setItems((list) => list.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const remove = (i: number) => setItems((list) => list.filter((_, j) => j !== i));
  const move = (i: number, dir: -1 | 1) =>
    setItems((list) => {
      const next = [...list];
      const j = i + dir;
      if (j < 0 || j >= next.length) return list;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const add = () =>
    setItems((list) => [...list, { title: '', description: '', amount: Math.max(0, check.remaining) }]);
  const balance = () => {
    const parts = splitEvenly(total, items.length);
    setItems((list) => list.map((it, i) => ({ ...it, amount: parts[i] })));
  };

  const save = async () => {
    setTouched(true);
    if (!check.valid) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await client.plan(data.escrow.id, items));
    } catch (e) {
      setError(e instanceof EscrowApiError ? e.message : 'Could not save the plan.');
    } finally {
      setBusy(false);
    }
  };

  const pct = total > 0 ? Math.min(100, Math.round((check.allocated / total) * 100)) : 0;

  return (
    <div className="space-y-4 rounded-lg border border-primary/30 bg-primary/5 p-4">
      <div>
        <h4 className="font-semibold">Plan milestones</h4>
        <p className="text-sm text-muted-foreground">
          Split {money(total)} into stages. The creator gets paid as you release each one.
        </p>
      </div>

      <div>
        <div className="flex justify-between text-xs">
          <span>Allocated {money(check.allocated)} of {money(total)}</span>
          <span className={cn(check.remaining !== 0 && 'font-medium text-destructive')} aria-live="polite">
            {check.remaining === 0 ? 'Balanced' : check.remaining > 0 ? `${money(check.remaining)} left` : `${money(-check.remaining)} over`}
          </span>
        </div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
          <div className={cn('h-full', check.remaining < 0 ? 'bg-destructive' : 'bg-primary')} style={{ width: `${pct}%` }} />
        </div>
      </div>

      <ol className="space-y-3">
        {items.map((it, i) => {
          const rowError = touched ? check.rowErrors[i] : undefined;
          return (
            <li key={i} className="rounded-md border border-border bg-card p-3">
              <div className="flex flex-wrap items-start gap-2">
                <span className="mt-2 w-5 text-sm text-muted-foreground">{i + 1}.</span>
                <div className="min-w-[180px] flex-1 space-y-2">
                  <label htmlFor={`${ids}-t${i}`} className="sr-only">Milestone {i + 1} title</label>
                  <Input
                    id={`${ids}-t${i}`}
                    value={it.title}
                    onChange={(e) => update(i, { title: e.target.value })}
                    placeholder="e.g. Wireframes"
                    maxLength={200}
                    aria-invalid={Boolean(rowError)}
                  />
                  <label htmlFor={`${ids}-d${i}`} className="sr-only">Milestone {i + 1} description</label>
                  <Textarea
                    id={`${ids}-d${i}`}
                    value={it.description}
                    onChange={(e) => update(i, { description: e.target.value })}
                    placeholder="What's delivered (optional)"
                    rows={2}
                    maxLength={2000}
                  />
                </div>
                <div className="w-28">
                  <label htmlFor={`${ids}-a${i}`} className="sr-only">Milestone {i + 1} amount</label>
                  <Input
                    id={`${ids}-a${i}`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    value={Number.isFinite(it.amount) ? it.amount : ''}
                    onChange={(e) => update(i, { amount: e.target.value === '' ? NaN : Number(e.target.value) })}
                    aria-invalid={Boolean(rowError)}
                  />
                </div>
                <div className="flex gap-1">
                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move milestone ${i + 1} up`}>
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={`Move milestone ${i + 1} down`}>
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove(i)} disabled={items.length === 1} aria-label={`Remove milestone ${i + 1}`}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
              {rowError && <p className="mt-1 pl-7 text-xs text-destructive">{rowError}</p>}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={add} disabled={items.length >= PLAN_MAX_ITEMS}>
          <Plus className="mr-1 h-4 w-4" aria-hidden="true" /> Add milestone
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={balance} disabled={items.length === 0}>
          <Wand2 className="mr-1 h-4 w-4" aria-hidden="true" /> Split evenly
        </Button>
      </div>

      {(touched && check.error) || error ? (
        <p role="alert" className="text-sm text-destructive">{error ?? check.error}</p>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="button" onClick={save} disabled={busy} aria-busy={busy}>
          {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
          Save plan
        </Button>
      </div>
    </div>
  );
}

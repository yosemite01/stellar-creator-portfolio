'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Gavel, RefreshCw } from 'lucide-react';
import { DisputeDetail } from './components/DisputeDetail';
import { DisputeFilters } from './components/DisputeFilters';
import { DisputeList } from './components/DisputeList';
import { Toast } from './components/Toast';
import { RESOLUTION_LABELS, type Dispute, type Resolution, type StatusFilter } from './types';

export default function AdminDisputesPage() {
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [resolving, setResolving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [stepUpToken, setStepUpToken] = useState<string | null>(null);
  const [stepUpPrompt, setStepUpPrompt] = useState<Resolution | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpError, setStepUpError] = useState<string | null>(null);
  const [stepUpBusy, setStepUpBusy] = useState(false);

  const LIMIT = 20;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/admin/disputes?status=${statusFilter}&page=${page}&limit=${LIMIT}`,
      );
      if (!res.ok) throw new Error('Failed to load disputes');
      const data = await res.json();
      setDisputes(data.disputes);
      setTotal(data.total);
    } catch {
      notify('Failed to load disputes');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page]);

  useEffect(() => { load(); }, [load]);

  const selected = disputes.find((d) => d.id === selectedId) ?? null;

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }

  async function resolve(resolution: Resolution) {
    if (!selected) return;
    if (!stepUpToken) {
      setStepUpPrompt(resolution);
      setStepUpCode('');
      setStepUpError(null);
      return;
    }
    setResolving(true);
    try {
      const res = await fetch(`/api/admin/disputes/${selected.id}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Step-Up-Token': stepUpToken,
        },
        body: JSON.stringify({ resolution, note: note.trim() || undefined }),
      });
      if (!res.ok) {
        const err = await res.json();
        if (res.status === 401 || res.status === 403) {
          setStepUpToken(null);
          setStepUpPrompt(resolution);
          setStepUpCode('');
          setStepUpError(err.error ?? 'Step-up authentication required');
          return;
        }
        throw new Error(err.error ?? 'Failed to resolve');
      }
      notify(`Resolved: ${RESOLUTION_LABELS[resolution]}`);
      setNote('');
      setSelectedId(null);
      setStepUpToken(null);
      await load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Error resolving dispute');
    } finally {
      setResolving(false);
    }
  }

  async function confirmStepUp() {
    if (!stepUpPrompt) return;
    setStepUpBusy(true);
    setStepUpError(null);
    try {
      const res = await fetch('/api/admin/step-up', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: stepUpCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        throw new Error(data.error ?? 'Step-up authentication failed');
      }
      setStepUpToken(data.token);
      const pending = stepUpPrompt;
      setStepUpPrompt(null);
      setStepUpCode('');
      await resolve(pending);
    } catch (e: unknown) {
      setStepUpError(e instanceof Error ? e.message : 'Step-up authentication failed');
    } finally {
      setStepUpBusy(false);
    }
  }

  const totalPages = Math.ceil(total / LIMIT);

  return (
    <div className="space-y-6">
      <Toast message={toast ?? ''} />

      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/admin"><ArrowLeft className="mr-1 h-4 w-4" />Admin</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Gavel className="h-5 w-5" />
            Dispute Management
          </CardTitle>
          <CardDescription>
            Review disputes and trigger on-chain resolution. All actions are logged to the audit trail.
          </CardDescription>
        </CardHeader>
      </Card>

      <DisputeFilters
        current={statusFilter}
        onChange={(s) => { setStatusFilter(s); setPage(1); setSelectedId(null); }}
        total={total}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <DisputeList
          disputes={disputes}
          loading={loading}
          selectedId={selectedId}
          onSelect={(id) => { setSelectedId(id); setNote(''); setStepUpToken(null); }}
          totalPages={totalPages}
          currentPage={page}
          onPageChange={setPage}
        />

        <DisputeDetail
          dispute={selected}
          note={note}
          onNoteChange={setNote}
          onResolve={resolve}
          resolving={resolving}
        />
      </div>

      {stepUpPrompt && (
        <Card>
          <CardHeader>
            <CardTitle>Step-up authentication required</CardTitle>
            <CardDescription>
              Confirm your identity to resolve this dispute as{' '}
              {RESOLUTION_LABELS[stepUpPrompt]}. This action is recorded in the audit log.
            </CardDescription>
          </CardHeader>
          <div className="space-y-3 px-6 pb-6">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={stepUpCode}
              onChange={(e) => setStepUpCode(e.target.value)}
              placeholder="Enter verification code"
              className="w-full rounded-md border px-3 py-2 text-sm"
            />
            {stepUpError && <p className="text-sm text-red-600">{stepUpError}</p>}
            <div className="flex gap-2">
              <Button size="sm" onClick={confirmStepUp} disabled={stepUpBusy || !stepUpCode.trim()}>
                {stepUpBusy ? 'Verifying…' : 'Verify and resolve'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => { setStepUpPrompt(null); setStepUpCode(''); setStepUpError(null); }}
                disabled={stepUpBusy}
              >
                Cancel
              </Button>
            </div>
          </div>
        </Card>
      )}

      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className="mr-1 h-4 w-4" />
          Refresh
        </Button>
      </div>
    </div>
  );
}

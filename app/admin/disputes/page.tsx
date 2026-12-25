'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from '@/components/ui/link';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Gavel, RefreshCw } from 'lucide-react';
import { DisputeDetail } from './components/DisputeDetail';
import { DisputeFilters } from './components/DisputeFilters';
import { DisputeList } from './components/DisputeList';
import { Toast } from './components/Toast';
import { RESOLUTION_LABELS, type Dispute, type Resolution, type StatusFilter } from './types';
import { performStepUp } from '@/lib/auth/webauthn-client';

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
  const [stepUpPrompt, setStepUpPrompt] = useState<Resolution | null>(null);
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

  // Resolving moves escrowed funds, so the server requires a PAYOUT_APPROVAL
  // step-up cookie (set by POST /api/admin/step-up after a WebAuthn
  // assertion). A 403 STEP_UP_REQUIRED opens the security-key prompt.
  async function resolve(resolution: Resolution) {
    if (!selected) return;
    setResolving(true);
    try {
      const res = await fetch(`/api/admin/disputes/${selected.id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolution, note: note.trim() || undefined }),
      });
      if (!res.ok) {
        const err = await res.json();
        if (res.status === 403 && err.code === 'STEP_UP_REQUIRED') {
          setStepUpPrompt(resolution);
          setStepUpError(null);
          return;
        }
        throw new Error(err.error ?? 'Failed to resolve');
      }
      notify(`Resolved: ${RESOLUTION_LABELS[resolution]}`);
      setNote('');
      setSelectedId(null);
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
      await performStepUp('PAYOUT_APPROVAL');
      const pending = stepUpPrompt;
      setStepUpPrompt(null);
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
          onSelect={(id) => { setSelectedId(id); setNote(''); }}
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
            <p className="text-sm text-muted-foreground">
              Use your registered security key or passkey to continue.
            </p>
            {stepUpError && <p className="text-sm text-red-600">{stepUpError}</p>}
            <div className="flex gap-2">
              <Button size="sm" onClick={confirmStepUp} disabled={stepUpBusy}>
                {stepUpBusy ? 'Waiting for security key…' : 'Verify with security key'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => { setStepUpPrompt(null); setStepUpError(null); }}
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

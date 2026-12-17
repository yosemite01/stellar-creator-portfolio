'use client';

import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  XCircle, Flag, MessageSquare, User, Briefcase, Star,
  AlertTriangle, Ban, Trash2,
} from 'lucide-react';
import { StatusBadge } from '@/components/ui/status-badge';

/** Shape returned by GET /api/admin/moderation (server/services/moderation.ts). */
interface QueueReport {
  id: string;
  reason: string;
  details: string | null;
  createdAt: string;
  action: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  reporter: { id: string; name: string | null };
}
interface QueueItem {
  targetType: 'bounty' | 'review' | 'creator' | 'message';
  targetId: string;
  reportCount: number;
  latestAt: string;
  reasons: Record<string, number>;
  target: { ownerId: string; preview: string } | null;
  reports: QueueReport[];
}
type ResolveAction = 'dismiss' | 'remove' | 'suspend_owner';

/** Content with this many reports is auto-blurred pending review. */
const AUTO_BLUR_THRESHOLD = 3;

const TYPE_ICON: Record<QueueItem['targetType'], React.ElementType> = {
  bounty: Briefcase,
  creator: User,
  message: MessageSquare,
  review: Star,
};

// ── Filter tabs ───────────────────────────────────────────────────────────────

const FILTERS = ['open', 'actioned', 'dismissed'] as const;
type FilterValue = typeof FILTERS[number];

// ── Dialogs ───────────────────────────────────────────────────────────────────

interface ReasonDialogProps {
  title: string;
  label: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

function ReasonDialog({ title, label, onConfirm, onCancel }: ReasonDialogProps) {
  const [value, setValue] = useState('');
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reason-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
    >
      <div className="bg-card border border-border rounded-xl shadow-lg p-6 w-full max-w-md space-y-4">
        <h2 id="reason-dialog-title" className="text-lg font-semibold">{title}</h2>
        <div>
          <label htmlFor="reason-input" className="block text-sm font-medium mb-1">
            {label} <span aria-hidden="true">*</span>
          </label>
          <textarea
            id="reason-input"
            rows={3}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-required="true"
            className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            placeholder="Provide a reason…"
          />
        </div>
        <div className="flex gap-2 justify-end">
          <Button variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
          <Button size="sm" disabled={!value.trim()} onClick={() => onConfirm(value.trim())}>
            Confirm
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function AdminReportsPage() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterValue>('open');
  const [toast, setToast] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ action: ResolveAction; item: QueueItem } | null>(null);
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30); // Default: 30 days ago
    return d.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [exporting, setExporting] = useState<string | null>(null);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/moderation?status=${filter}&limit=100`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setItems(data.items);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  /** Resolves every open report on the target; audited server-side. */
  async function resolve(item: QueueItem, action: ResolveAction, note: string) {
    const res = await fetch('/api/admin/moderation/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType: item.targetType, targetId: item.targetId, action, note }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify(`Failed: ${data.error ?? res.statusText}`);
      return;
    }
    const label = action === 'dismiss' ? 'dismissed' : action === 'remove' ? 'removed' : 'owner suspended';
    notify(`${data.resolvedReports} report(s) resolved: ${label}.`);
    await load();
  }

  const filtered = items;

  const handleExport = async (reportType: string, format: 'csv' | 'json') => {
    try {
      setExporting(`${reportType}-${format}`);
      const params = new URLSearchParams({
        startDate,
        endDate,
        format,
      });
      const url = `/api/admin/reports/${reportType}?${params.toString()}`;

      // Trigger download
      const link = document.createElement('a');
      link.href = url;
      link.download = `${reportType}-report.${format === 'csv' ? 'csv' : 'json'}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      notify(`${reportType} report exported as ${format.toUpperCase()}`);
    } catch (error) {
      console.error('Export failed:', error);
      notify(`Failed to export ${reportType} report`);
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold mb-1">Content Moderation Queue</h1>
        <p className="text-muted-foreground text-sm">
          {loading ? 'Loading…' : `${total} reported item${total === 1 ? '' : 's'} (${filter})`}
        </p>
      </div>

      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 py-3 rounded-lg bg-primary/10 text-primary text-sm border border-primary/20"
        >
          {toast}
        </div>
      )}

      {error && (
        <div role="alert" className="px-4 py-3 rounded-lg bg-red-500/5 text-red-600 text-sm border border-red-500/20">
          {error} <Button size="sm" variant="ghost" onClick={load}>Retry</Button>
        </div>
      )}

      {/* Auto-blur notice */}
      {filter === 'open' && items.some((i) => i.reportCount >= AUTO_BLUR_THRESHOLD) && (
        <div
          role="note"
          className="flex items-start gap-2 px-4 py-3 rounded-lg bg-amber-500/10 text-amber-700 text-sm border border-amber-500/20"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Items marked <strong>Auto-blurred</strong> have 3+ flags and are hidden from users
            pending your review.
          </span>
        </div>
      )}

      {/* Filter tabs */}
      <div role="tablist" aria-label="Filter reports by status" className="flex flex-wrap gap-2">
        {FILTERS.map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={filter === s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              filter === s
                ? 'bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-secondary'
            }`}
          >
            {s.charAt(0).toUpperCase() + s.slice(1)}
            {filter === s && !loading && (
              <span className="ml-1.5 text-xs opacity-70">{total}</span>
            )}
          </button>
        ))}
      </div>

      {/* Date range filter and export section */}
      <div className="space-y-4">
        <div className="flex flex-wrap gap-4 items-end">
          <div>
            <label htmlFor="start-date" className="block text-sm font-medium mb-1">
              Start Date
            </label>
            <input
              id="start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-3 py-2 border border-border rounded-lg bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label htmlFor="end-date" className="block text-sm font-medium mb-1">
              End Date
            </label>
            <input
              id="end-date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-3 py-2 border border-border rounded-lg bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>

        {/* Export buttons */}
        <div className="space-y-2">
          <p className="text-sm font-medium">Export Reports</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {['users', 'bounties', 'disputes', 'revenue'].map((reportType) => (
              <div key={reportType} className="flex gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1 text-xs"
                  onClick={() => handleExport(reportType, 'csv')}
                  disabled={!!exporting}
                  aria-label={`Export ${reportType} as CSV`}
                >
                  {exporting === `${reportType}-csv` ? 'Exporting...' : `${reportType} CSV`}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1 text-xs"
                  onClick={() => handleExport(reportType, 'json')}
                  disabled={!!exporting}
                  aria-label={`Export ${reportType} as JSON`}
                >
                  {exporting === `${reportType}-json` ? 'Exporting...' : `${reportType} JSON`}
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Report cards */}
      <div className="space-y-3" role="tabpanel" aria-label={`${filter} reports`}>
        {filtered.map((item) => {
          const Icon = TYPE_ICON[item.targetType] ?? Flag;
          const key = `${item.targetType}:${item.targetId}`;
          const title = item.target?.preview ?? `[deleted ${item.targetType}]`;
          const latest = item.reports[0];
          return (
            <Card key={key}>
              <CardContent className="pt-4 pb-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="mt-0.5 p-1.5 rounded-md bg-muted" aria-hidden="true">
                      <Icon size={14} className="text-muted-foreground" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="font-medium text-sm">{title}</span>
                        <StatusBadge status={filter} />
                        <span className="text-xs text-muted-foreground capitalize">{item.targetType}</span>
                        {filter === 'open' && item.reportCount >= AUTO_BLUR_THRESHOLD && (
                          <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 border border-amber-500/20 font-medium">
                            <AlertTriangle size={10} aria-hidden="true" />
                            Auto-blurred
                          </span>
                        )}
                        <span
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                          aria-label={`${item.reportCount} reports`}
                        >
                          <Flag size={10} aria-hidden="true" />
                          {item.reportCount}
                        </span>
                      </div>

                      <p className="text-sm text-foreground mb-1">
                        {Object.entries(item.reasons).map(([r, n]) => `${r} (${n})`).join(' · ')}
                      </p>
                      {latest?.details && (
                        <p className="text-sm text-muted-foreground mb-1">&ldquo;{latest.details}&rdquo;</p>
                      )}

                      <p className="text-xs text-muted-foreground">
                        Latest by <strong>{latest?.reporter.name ?? 'Unknown'}</strong> ·{' '}
                        {new Date(item.latestAt).toISOString().slice(0, 10)}
                        {item.target && <> · Owner: <strong>{item.target.ownerId}</strong></>}
                      </p>

                      {latest?.resolutionNote && (
                        <p className="text-xs text-purple-700 mt-1">
                          Resolution ({latest.action}): {latest.resolutionNote}
                        </p>
                      )}
                    </div>
                  </div>

                  {filter === 'open' && (
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-7 text-xs gap-1"
                        onClick={() => setDialog({ action: 'remove', item })}
                        aria-label={`Remove content: ${title}`}
                      >
                        <Trash2 size={12} aria-hidden="true" /> Remove
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1"
                        onClick={() => setDialog({ action: 'suspend_owner', item })}
                        aria-label={`Suspend owner of: ${title}`}
                      >
                        <Ban size={12} aria-hidden="true" /> Suspend owner
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs gap-1"
                        onClick={() => setDialog({ action: 'dismiss', item })}
                        aria-label={`Dismiss reports: ${title}`}
                      >
                        <XCircle size={12} aria-hidden="true" /> Dismiss
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}

        {!loading && !error && filtered.length === 0 && (
          <div className="text-center py-12 text-muted-foreground text-sm">
            No reports in this category
          </div>
        )}
      </div>

      {/* Resolution note dialog (note is required and stored in the audit log) */}
      {dialog && (
        <ReasonDialog
          title={
            dialog.action === 'remove' ? 'Remove Content'
              : dialog.action === 'suspend_owner' ? 'Suspend Content Owner'
              : 'Dismiss Reports'
          }
          label="Resolution note"
          onConfirm={(note) => {
            const { item, action } = dialog;
            setDialog(null);
            void resolve(item, action, note);
          }}
          onCancel={() => setDialog(null)}
        />
      )}
    </div>
  );
}

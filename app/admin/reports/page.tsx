'use client';

import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/components/providers/i18n-provider';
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

const REPORT_TYPES = ['users', 'bounties', 'disputes', 'revenue'] as const;

// ── Dialogs ───────────────────────────────────────────────────────────────────

interface ReasonDialogProps {
  title: string;
  label: string;
  placeholder: string;
  cancelLabel: string;
  confirmLabel: string;
  requiredMarker: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

function ReasonDialog({
  title,
  label,
  placeholder,
  cancelLabel,
  confirmLabel,
  requiredMarker,
  onConfirm,
  onCancel,
}: ReasonDialogProps) {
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
            {label} <span aria-hidden="true">{requiredMarker}</span>
          </label>
          <textarea
            id="reason-input"
            rows={3}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-required="true"
            className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            placeholder={placeholder}
          />
        </div>
        <div className="flex gap-2 justify-end">
          <Button variant="outline" size="sm" onClick={onCancel}>{cancelLabel}</Button>
          <Button size="sm" disabled={!value.trim()} onClick={() => onConfirm(value.trim())}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function AdminReportsPage() {
  const { t, formatNumber } = useI18n();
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
      if (!res.ok) {
        throw new Error(data.error ?? t('admin.common.requestFailed', { status: res.status }));
      }
      setItems(data.items);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('admin.reports.loadError'));
    } finally {
      setLoading(false);
    }
  }, [filter, t]);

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
      notify(t('admin.common.actionFailed', { reason: data.error ?? res.statusText }));
      return;
    }
    const labelKey =
      action === 'dismiss'
        ? 'admin.reports.resolutionLabels.dismiss'
        : action === 'remove'
          ? 'admin.reports.resolutionLabels.remove'
          : 'admin.reports.resolutionLabels.suspendOwner';
    notify(
      t('admin.reports.resolvedToast', {
        count: data.resolvedReports,
        action: t(labelKey),
      }),
    );
    await load();
  }

  const filtered = items;

  const handleExport = async (reportType: string, format: 'csv' | 'json') => {
    const localizedType = t(`admin.reports.export.types.${reportType}`);
    const formatUpper = format.toUpperCase();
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

      notify(
        t('admin.reports.export.success', {
          type: localizedType,
          format: formatUpper,
        }),
      );
    } catch (exportError) {
      console.error('Export failed:', exportError);
      notify(t('admin.reports.export.error', { type: localizedType }));
    } finally {
      setExporting(null);
    }
  };

  const activeFilterLabel = t(`admin.reports.filters.${filter}`);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold mb-1">{t('admin.reports.title')}</h1>
        <p className="text-muted-foreground text-sm">
          {loading
            ? t('admin.reports.loading')
            : t(total === 1 ? 'admin.reports.countOne' : 'admin.reports.countMany', {
                count: formatNumber(total),
                filter: activeFilterLabel,
              })}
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
          {error}{' '}
          <Button size="sm" variant="ghost" onClick={load}>
            {t('admin.common.retry')}
          </Button>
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
            {t('admin.reports.autoBlur.prefix')}{' '}
            <strong>{t('admin.reports.autoBlur.badge')}</strong>{' '}
            {t('admin.reports.autoBlur.suffix')}
          </span>
        </div>
      )}

      {/* Filter tabs */}
      <div role="tablist" aria-label={t('admin.reports.filters.ariaLabel')} className="flex flex-wrap gap-2">
        {FILTERS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={filter === s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              filter === s
                ? 'bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-secondary'
            }`}
          >
            {t(`admin.reports.filters.${s}`)}
            {filter === s && !loading && (
              <span className="ml-1.5 text-xs opacity-70">{formatNumber(total)}</span>
            )}
          </button>
        ))}
      </div>

      {/* Date range filter and export section */}
      <div className="space-y-4">
        <div className="flex flex-wrap gap-4 items-end">
          <div>
            <label htmlFor="start-date" className="block text-sm font-medium mb-1">
              {t('admin.reports.export.startDate')}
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
              {t('admin.reports.export.endDate')}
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
          <p className="text-sm font-medium">{t('admin.reports.export.heading')}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {REPORT_TYPES.map((reportType) => {
              const typeLabel = t(`admin.reports.export.types.${reportType}`);
              return (
                <div key={reportType} className="flex gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 text-xs"
                    onClick={() => handleExport(reportType, 'csv')}
                    disabled={!!exporting}
                    aria-label={t('admin.reports.export.ariaLabel', { type: typeLabel, format: 'CSV' })}
                  >
                    {exporting === `${reportType}-csv`
                      ? t('admin.reports.export.exporting')
                      : t('admin.reports.export.buttonLabel', { type: typeLabel, format: 'CSV' })}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 text-xs"
                    onClick={() => handleExport(reportType, 'json')}
                    disabled={!!exporting}
                    aria-label={t('admin.reports.export.ariaLabel', { type: typeLabel, format: 'JSON' })}
                  >
                    {exporting === `${reportType}-json`
                      ? t('admin.reports.export.exporting')
                      : t('admin.reports.export.buttonLabel', { type: typeLabel, format: 'JSON' })}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Report cards */}
      <div
        className="space-y-3"
        role="tabpanel"
        aria-label={t('admin.reports.filters.panelAria', { filter: activeFilterLabel })}
      >
        {filtered.map((item) => {
          const Icon = TYPE_ICON[item.targetType] ?? Flag;
          const key = `${item.targetType}:${item.targetId}`;
          const title = item.target?.preview ?? t('admin.reports.item.deletedTarget', { type: item.targetType });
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
                            {t('admin.reports.autoBlur.badge')}
                          </span>
                        )}
                        <span
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                          aria-label={t('admin.reports.item.reportCountAria', { count: item.reportCount })}
                        >
                          <Flag size={10} aria-hidden="true" />
                          {formatNumber(item.reportCount)}
                        </span>
                      </div>

                      <p className="text-sm text-foreground mb-1">
                        {Object.entries(item.reasons).map(([r, n]) => `${r} (${n})`).join(' · ')}
                      </p>
                      {latest?.details && (
                        <p className="text-sm text-muted-foreground mb-1">{`\u201C${latest.details}\u201D`}</p>
                      )}

                      <p className="text-xs text-muted-foreground">
                        {t('admin.reports.item.latestBy')}{' '}
                        <strong>{latest?.reporter.name ?? t('admin.common.unknown')}</strong>{' '}
                        {`· ${new Date(item.latestAt).toISOString().slice(0, 10)}`}
                        {item.target && (
                          <>
                            {' · '}
                            {t('admin.reports.item.ownerLabel')}{' '}
                            <strong>{item.target.ownerId}</strong>
                          </>
                        )}
                      </p>

                      {latest?.resolutionNote && (
                        <p className="text-xs text-purple-700 mt-1">
                          {t('admin.reports.item.resolutionLine', {
                            action: latest.action ?? '',
                            note: latest.resolutionNote,
                          })}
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
                        aria-label={t('admin.reports.actions.removeAria', { title })}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        {t('admin.reports.actions.remove')}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1"
                        onClick={() => setDialog({ action: 'suspend_owner', item })}
                        aria-label={t('admin.reports.actions.suspendOwnerAria', { title })}
                      >
                        <Ban size={12} aria-hidden="true" />
                        {t('admin.reports.actions.suspendOwner')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs gap-1"
                        onClick={() => setDialog({ action: 'dismiss', item })}
                        aria-label={t('admin.reports.actions.dismissAria', { title })}
                      >
                        <XCircle size={12} aria-hidden="true" />
                        {t('admin.reports.actions.dismiss')}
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
            {t('admin.reports.item.empty')}
          </div>
        )}
      </div>

      {/* Resolution note dialog (note is required and stored in the audit log) */}
      {dialog && (
        <ReasonDialog
          title={
            dialog.action === 'remove'
              ? t('admin.reports.dialog.removeTitle')
              : dialog.action === 'suspend_owner'
                ? t('admin.reports.dialog.suspendTitle')
                : t('admin.reports.dialog.dismissTitle')
          }
          label={t('admin.reports.dialog.reasonLabel')}
          placeholder={t('admin.reports.dialog.reasonPlaceholder')}
          cancelLabel={t('admin.common.cancel')}
          confirmLabel={t('admin.common.confirm')}
          requiredMarker={t('admin.reports.dialog.requiredMarker')}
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

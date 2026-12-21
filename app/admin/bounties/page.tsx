'use client';

import { useState, useEffect, useCallback, Fragment } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/components/providers/i18n-provider';
import { Search, Flag, CheckCircle, Trash2, AlertTriangle } from 'lucide-react';
import type { AdminBounty } from '@/lib/services/admin-service';
import { StatusBadge } from '@/components/ui/status-badge';

type ModerationAction = 'flag' | 'approve' | 'delete';

export default function AdminBountiesPage() {
  const { t, formatCurrency, formatNumber } = useI18n();
  const [bounties, setBounties] = useState<AdminBounty[]>([]);
  const [total, setTotal] = useState(0);
  const [flaggedCount, setFlaggedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: '100' });
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter !== 'All') params.set('status', statusFilter);
      const res = await fetch(`/api/admin/bounties?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error ?? t('admin.common.requestFailed', { status: res.status }));
      }
      setBounties(data.items);
      setTotal(data.total);
      setFlaggedCount(data.flaggedCount);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('admin.bounties.loadError'));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, t]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  async function moderate(bounty: AdminBounty, action: ModerationAction, note?: string): Promise<boolean> {
    const res = await fetch(`/api/admin/bounties/${encodeURIComponent(bounty.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...(note ? { note } : {}) }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      notify(t('admin.common.actionFailed', { reason: data.error ?? res.statusText }));
      return false;
    }
    return true;
  }

  // Search and status filtering happen server-side.
  const filtered = bounties;

  async function flagBounty(bounty: AdminBounty) {
    if (await moderate(bounty, 'flag', t('admin.bounties.defaultFlagNote'))) {
      notify(t('admin.bounties.notifyFlagged', { title: bounty.title }));
      await load();
    }
  }

  async function approveBounty(bounty: AdminBounty) {
    if (await moderate(bounty, 'approve')) {
      notify(t('admin.bounties.notifyApproved', { title: bounty.title }));
      await load();
    }
  }

  async function deleteBounty(bounty: AdminBounty) {
    if (await moderate(bounty, 'delete')) {
      notify(t('admin.bounties.notifyCancelled', { title: bounty.title }));
      await load();
    }
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function bulkDelete() {
    const targets = bounties.filter((b) => selected.has(b.id));
    const results = await Promise.all(
      targets.map((b) => moderate(b, 'delete', t('admin.bounties.bulkDeleteNote'))),
    );
    setSelected(new Set());
    notify(
      t('admin.bounties.notifyBulkCancelled', {
        completed: results.filter(Boolean).length,
        total: targets.length,
      }),
    );
    await load();
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold mb-1">{t('admin.bounties.title')}</h1>
        <p className="text-muted-foreground text-sm">
          {t('admin.bounties.totalCount', { count: formatNumber(total) })}
        </p>
      </div>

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

      {flaggedCount > 0 && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-red-500/5 border border-red-500/20 text-sm">
          <AlertTriangle size={16} aria-hidden="true" className="text-red-500 shrink-0" />
          <span className="font-medium text-red-600">
            {t(
              flaggedCount === 1
                ? 'admin.bounties.flaggedBannerOne'
                : 'admin.bounties.flaggedBannerMany',
              { count: flaggedCount },
            )}
          </span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-48">
          <Search size={15} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t('admin.bounties.filters.searchPlaceholder')}
            aria-label={t('admin.bounties.filters.searchAria')}
            className="pl-9 h-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="h-9 px-3 rounded-md border border-input bg-background text-sm"
          aria-label={t('admin.bounties.filters.statusAria')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="All">{t('admin.bounties.filters.allStatus')}</option>
          <option value="open">{t('admin.bounties.filters.open')}</option>
          <option value="in-progress">{t('admin.bounties.filters.inProgress')}</option>
          <option value="flagged">{t('admin.bounties.filters.flagged')}</option>
          <option value="completed">{t('admin.bounties.filters.completed')}</option>
          <option value="cancelled">{t('admin.bounties.filters.cancelled')}</option>
        </select>
      </div>

      {selected.size > 0 && (
        <div className="flex items-center gap-3 px-4 py-2 rounded-lg bg-secondary border border-border text-sm">
          <span className="font-medium">
            {t('admin.bounties.bulk.selected', { count: selected.size })}
          </span>
          <Button size="sm" variant="destructive" onClick={bulkDelete}>
            {t('admin.bounties.bulk.deleteAll')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            {t('admin.bounties.bulk.clear')}
          </Button>
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-xs">
                  <th className="px-4 py-3 text-left w-8">
                    <input
                      type="checkbox"
                      aria-label={t('admin.bounties.table.selectAll')}
                      onChange={(e) =>
                        setSelected(e.target.checked ? new Set(filtered.map((b) => b.id)) : new Set())
                      }
                    />
                  </th>
                  <th className="px-4 py-3 text-left">{t('admin.bounties.table.bounty')}</th>
                  <th className="px-4 py-3 text-left">{t('admin.bounties.table.postedBy')}</th>
                  <th className="px-4 py-3 text-left">{t('admin.bounties.table.budget')}</th>
                  <th className="px-4 py-3 text-left">{t('admin.bounties.table.status')}</th>
                  <th className="px-4 py-3 text-left">{t('admin.bounties.table.applicants')}</th>
                  <th className="px-4 py-3 text-left">{t('admin.bounties.table.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {loading && filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground text-sm">
                      {t('admin.bounties.table.loading')}
                    </td>
                  </tr>
                )}
                {filtered.map((bounty) => (
                  <Fragment key={bounty.id}>
                    <tr className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={t('admin.bounties.table.selectItem', { title: bounty.title })}
                          checked={selected.has(bounty.id)}
                          onChange={() => toggleSelect(bounty.id)}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{bounty.title}</div>
                        <div className="text-xs text-muted-foreground">{`${bounty.category} · ${bounty.postedAt}`}</div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{bounty.postedBy}</td>
                      <td className="px-4 py-3 font-medium">
                        {formatCurrency(bounty.budget, 'USD', { maximumFractionDigits: 0 })}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={bounty.status} />
                      </td>
                      <td className="px-4 py-3">{formatNumber(bounty.applicants)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          {bounty.status === 'flagged' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs gap-1"
                              onClick={() => approveBounty(bounty)}
                            >
                              <CheckCircle size={12} aria-hidden="true" />
                              {t('admin.bounties.actions.approve')}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs gap-1"
                              onClick={() => flagBounty(bounty)}
                            >
                              <Flag size={12} aria-hidden="true" />
                              {t('admin.bounties.actions.flag')}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs text-destructive hover:text-destructive"
                            aria-label={t('admin.bounties.actions.deleteAria', { title: bounty.title })}
                            onClick={() => deleteBounty(bounty)}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                    {bounty.flagReason && (
                      <tr key={`${bounty.id}-flag`} className="border-b border-border bg-red-500/5">
                        <td colSpan={7} className="px-4 py-2 text-xs text-red-600 flex items-center gap-1.5">
                          <AlertTriangle size={12} aria-hidden="true" /> {bounty.flagReason}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
                {!loading && !error && filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8">
                      <div className="text-center space-y-3">
                        <p className="text-muted-foreground text-sm">
                          {t('admin.bounties.table.empty')}
                        </p>
                        <div className="flex items-center justify-center gap-2">
                          {(search || statusFilter !== 'All') && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setSearch('');
                                  setStatusFilter('All');
                                }}
                              >
                                {t('admin.bounties.table.clearFilters')}
                              </Button>
                              <span className="text-xs text-muted-foreground">
                                {t('admin.bounties.table.or')}
                              </span>
                            </>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              window.location.href = '/';
                            }}
                          >
                            {t('admin.bounties.table.viewMarketplace')}
                          </Button>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

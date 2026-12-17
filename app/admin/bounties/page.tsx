'use client';

import { useState, useEffect, useCallback, Fragment } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, Flag, CheckCircle, Trash2, AlertTriangle } from 'lucide-react';
import type { AdminBounty } from '@/lib/services/admin-service';
import { StatusBadge } from '@/components/ui/status-badge';

type ModerationAction = 'flag' | 'approve' | 'delete';

export default function AdminBountiesPage() {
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
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setBounties(data.items);
      setTotal(data.total);
      setFlaggedCount(data.flaggedCount);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load bounties');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  async function moderate(bounty: AdminBounty, action: ModerationAction, note?: string): Promise<boolean> {
    const res = await fetch(`/api/admin/bounties/${encodeURIComponent(bounty.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...(note ? { note } : {}) }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      notify(`Failed: ${data.error ?? res.statusText}`);
      return false;
    }
    return true;
  }

  // Search and status filtering happen server-side.
  const filtered = bounties;

  async function flagBounty(bounty: AdminBounty) {
    if (await moderate(bounty, 'flag', 'Flagged by admin for review')) {
      notify(`"${bounty.title}" flagged.`);
      await load();
    }
  }

  async function approveBounty(bounty: AdminBounty) {
    if (await moderate(bounty, 'approve')) {
      notify(`"${bounty.title}" approved.`);
      await load();
    }
  }

  async function deleteBounty(bounty: AdminBounty) {
    if (await moderate(bounty, 'delete')) {
      notify(`"${bounty.title}" cancelled.`);
      await load();
    }
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function bulkDelete() {
    const targets = bounties.filter((b) => selected.has(b.id));
    const results = await Promise.all(targets.map((b) => moderate(b, 'delete', 'Bulk action')));
    setSelected(new Set());
    notify(`${results.filter(Boolean).length} of ${targets.length} bounties cancelled.`);
    await load();
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold mb-1">Bounty Moderation</h1>
        <p className="text-muted-foreground text-sm">{total} total bounties</p>
      </div>

      {toast && (
        <div className="px-4 py-3 rounded-lg bg-primary/10 text-primary text-sm border border-primary/20">{toast}</div>
      )}

      {error && (
        <div role="alert" className="px-4 py-3 rounded-lg bg-red-500/5 text-red-600 text-sm border border-red-500/20">
          {error} <Button size="sm" variant="ghost" onClick={load}>Retry</Button>
        </div>
      )}

      {flaggedCount > 0 && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-red-500/5 border border-red-500/20 text-sm">
          <AlertTriangle size={16} aria-hidden="true" className="text-red-500 shrink-0" />
          <span className="font-medium text-red-600">{flaggedCount} flagged bounti{flaggedCount > 1 ? 'es' : 'y'} need review</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-48">
          <Search size={15} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search bounties..." aria-label="Search bounties" className="pl-9 h-9" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select
          className="h-9 px-3 rounded-md border border-input bg-background text-sm"
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="All">All Status</option>
          <option value="open">Open</option>
          <option value="in-progress">In Progress</option>
          <option value="flagged">Flagged</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {selected.size > 0 && (
        <div className="flex items-center gap-3 px-4 py-2 rounded-lg bg-secondary border border-border text-sm">
          <span className="font-medium">{selected.size} selected</span>
          <Button size="sm" variant="destructive" onClick={bulkDelete}>Delete all</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-xs">
                  <th className="px-4 py-3 text-left w-8">
                    <input type="checkbox" aria-label="Select all bounties" onChange={(e) => setSelected(e.target.checked ? new Set(filtered.map((b) => b.id)) : new Set())} />
                  </th>
                  <th className="px-4 py-3 text-left">Bounty</th>
                  <th className="px-4 py-3 text-left">Posted By</th>
                  <th className="px-4 py-3 text-left">Budget</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-left">Applicants</th>
                  <th className="px-4 py-3 text-left">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && filtered.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground text-sm">Loading bounties…</td></tr>
                )}
                {filtered.map((bounty) => (
                  <Fragment key={bounty.id}>
                    <tr className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3">
                        <input type="checkbox" aria-label={`Select ${bounty.title}`} checked={selected.has(bounty.id)} onChange={() => toggleSelect(bounty.id)} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{bounty.title}</div>
                        <div className="text-xs text-muted-foreground">{bounty.category} · {bounty.postedAt}</div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{bounty.postedBy}</td>
                      <td className="px-4 py-3 font-medium">${bounty.budget.toLocaleString()}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={bounty.status} />
                      </td>
                      <td className="px-4 py-3">{bounty.applicants}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          {bounty.status === 'flagged' ? (
                            <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => approveBounty(bounty)}>
                              <CheckCircle size={12} aria-hidden="true" /> Approve
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => flagBounty(bounty)}>
                              <Flag size={12} aria-hidden="true" /> Flag
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive hover:text-destructive" aria-label={`Delete ${bounty.title}`} onClick={() => deleteBounty(bounty)}>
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
                        <p className="text-muted-foreground text-sm">No bounties match your filters.</p>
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
                                Clear Filters
                              </Button>
                              <span className="text-xs text-muted-foreground">or</span>
                            </>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => window.location.href = '/'}
                          >
                            View on Marketplace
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

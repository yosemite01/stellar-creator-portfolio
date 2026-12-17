'use client';

import { useState, useMemo, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Search, Lock, Unlock, RefreshCw, AlertTriangle } from 'lucide-react';

// Types for real audit log data
interface AuditLogEntry {
  id: string;
  action: string;
  adminName: string;
  targetId: string;
  targetLabel: string;
  timestamp: string;
  note?: string;
  prevHash?: string | null;
  entryHash?: string;
  isTampered?: boolean;
  anchoredAt?: string | null;
}

const ACTION_LABELS: Record<string, string> = {
  'user.suspend': 'Suspended user',
  'user.activate': 'Activated user',
  'user.delete': 'Deleted user',
  'user.role_change': 'Changed role',
  'bounty.approve': 'Approved bounty',
  'bounty.flag': 'Flagged bounty',
  'bounty.delete': 'Deleted bounty',
  'report.resolve': 'Resolved report',
  'report.dismiss': 'Dismissed report',
  'verification.approve': 'Approved verification',
  'verification.revoke': 'Revoked verification',
  'db.backup': 'Database backup',
  'db.restore_drill': 'Restore drill test',
};

const ACTION_COLORS: Record<string, string> = {
  'user.suspend': 'text-red-500',
  'user.delete': 'text-red-500',
  'bounty.delete': 'text-red-500',
  'bounty.flag': 'text-amber-500',
  'user.activate': 'text-green-500',
  'bounty.approve': 'text-green-500',
  'verification.approve': 'text-green-500',
  'report.resolve': 'text-green-500',
  'verification.revoke': 'text-amber-500',
  'report.dismiss': 'text-muted-foreground',
  'user.role_change': 'text-blue-500',
  'db.backup': 'text-teal-500',
  'db.restore_drill': 'text-indigo-500',
};

function formatTimestamp(iso: string) {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

interface AuditFilters {
  actor: string;
  action: string;
  from: string;
  to: string;
}

interface AuditLogPage {
  items: AuditLogEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const PAGE_SIZE = 25;

async function fetchAuditLogs(page: number, filters: AuditFilters): Promise<AuditLogPage> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (filters.actor) params.set('actor', filters.actor);
  if (filters.action) params.set('action', filters.action);
  if (filters.from) params.set('from', new Date(filters.from).toISOString());
  if (filters.to) {
    // Inclusive end of the selected day.
    const end = new Date(filters.to);
    end.setHours(23, 59, 59, 999);
    params.set('to', end.toISOString());
  }
  const res = await fetch(`/api/admin/audit/logs?${params.toString()}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Failed to load audit logs (${res.status})`);
  }
  return res.json();
}

async function verifyAuditChain(): Promise<{
  isValid: boolean;
  tamperedEntries: string[];
  message: string;
}> {
  const res = await fetch('/api/admin/audit');
  const data = await res.json();
  return data;
}

export default function AdminAuditPage() {
  const [search, setSearch] = useState('');
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [verification, setVerification] = useState<{
    isValid: boolean;
    tamperedEntries: string[];
    message: string;
    verifiedAt?: string;
  } | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isAnchoring, setIsAnchoring] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState<AuditFilters>({ actor: '', action: '', from: '', to: '' });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    fetchAuditLogs(page, filters)
      .then((result) => {
        if (cancelled) return;
        setLogs(result.items);
        setTotal(result.total);
        setTotalPages(result.totalPages);
      })
      .catch((err: Error) => {
        if (!cancelled) setLoadError(err.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, filters]);

  useEffect(() => {
    // Auto-verify on load
    runVerification();
  }, []);

  function updateFilter(key: keyof AuditFilters, value: string) {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  }

  async function runVerification() {
    setIsVerifying(true);
    try {
      const result = await verifyAuditChain();
      setVerification({
        isValid: Boolean(result.isValid),
        tamperedEntries: result.tamperedEntries ?? [],
        message: result.message ?? 'Unable to verify audit chain',
        verifiedAt: (result as { verifiedAt?: string }).verifiedAt,
      });
    } catch {
      setVerification({ isValid: false, tamperedEntries: [], message: 'Unable to verify audit chain' });
    } finally {
      setIsVerifying(false);
    }
  }

  async function anchorChain() {
    setIsAnchoring(true);
    try {
      await fetch('/api/admin/audit', { method: 'POST' });
      await runVerification();
    } finally {
      setIsAnchoring(false);
    }
  }

  const filtered = useMemo(() => {
    if (!search) return logs;
    const q = search.toLowerCase();
    return logs.filter((l) =>
      l.targetLabel.toLowerCase().includes(q) ||
      l.adminName.toLowerCase().includes(q) ||
      ACTION_LABELS[l.action]?.toLowerCase().includes(q)
    );
  }, [search, logs]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold mb-1">Audit Log</h1>
          <p className="text-muted-foreground text-sm">
            Hash-chain verified tamper-evident audit trail
          </p>
        </div>
        
        <div className="flex items-center gap-2">
          {verification && (
            <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm ${
              verification.isValid 
                ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
            }`}>
              {verification.isValid ? <Lock size={16} /> : <AlertTriangle size={16} />}
              {verification.isValid ? 'Chain Verified' : 'Chain Compromised'}
              {!verification.isValid && verification.tamperedEntries.length > 0 && (
                <span>({verification.tamperedEntries.length} issues)</span>
              )}
            </div>
          )}
          
          <button
            onClick={runVerification}
            disabled={isVerifying}
            className="p-2 rounded-lg hover:bg-muted transition-colors disabled:opacity-50"
            title="Verify chain integrity"
          >
            <RefreshCw size={18} className={isVerifying ? 'animate-spin' : ''} />
          </button>
          
          <button
            onClick={anchorChain}
            disabled={isAnchoring || !verification?.isValid}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Lock size={16} />
            {isAnchoring ? 'Anchoring...' : 'Anchor on Stellar'}
          </button>
        </div>
      </div>

      {/* Verification Status Card */}
      {verification && (
        <Card>
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              {verification.isValid ? (
                <>
                  <div className="mt-1 text-green-500">
                    <Lock size={20} />
                  </div>
                  <div className="flex-1">
                    <h3 className="font-medium text-foreground">Hash Chain Verified</h3>
                    <p className="text-sm text-muted-foreground mt-1">{verification.message}</p>
                    {verification.verifiedAt && (
                      <p className="text-xs text-muted-foreground mt-2">
                        Last verified: {new Date(verification.verifiedAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-1 text-red-500">
                    <AlertTriangle size={20} />
                  </div>
                  <div className="flex-1">
                    <h3 className="font-medium text-foreground">Chain Integrity Compromised</h3>
                    <p className="text-sm text-muted-foreground mt-1">{verification.message}</p>
                    {verification.tamperedEntries.length > 0 && (
                      <div className="mt-3">
                        <p className="text-sm font-medium text-foreground">Tampered entries:</p>
                        <ul className="mt-1 space-y-1">
                          {verification.tamperedEntries.map((id) => (
                            <li key={id} className="text-xs font-mono text-red-600">
                              {id}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="relative w-full max-w-sm">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search this page..." className="pl-9 h-9" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Input
          aria-label="Filter by actor"
          placeholder="Actor (name, email or id)"
          className="h-9 w-56"
          value={filters.actor}
          onChange={(e) => updateFilter('actor', e.target.value)}
        />
        <select
          aria-label="Filter by action"
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={filters.action}
          onChange={(e) => updateFilter('action', e.target.value)}
        >
          <option value="">All actions</option>
          {Object.entries(ACTION_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <label className="flex flex-col text-xs text-muted-foreground">
          From
          <Input type="date" className="h-9" value={filters.from} onChange={(e) => updateFilter('from', e.target.value)} />
        </label>
        <label className="flex flex-col text-xs text-muted-foreground">
          To
          <Input type="date" className="h-9" value={filters.to} onChange={(e) => updateFilter('to', e.target.value)} />
        </label>
      </div>

      {loadError && (
        <div role="alert" className="rounded-lg bg-red-100 px-4 py-3 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-400">
          {loadError}
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="divide-y divide-border">
            {isLoading ? (
              <div className="px-4 py-8 text-center text-muted-foreground text-sm">Loading audit logs...</div>
            ) : filtered.length > 0 ? (
              filtered.map((log) => (
                <div key={log.id} className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-muted/30 transition-colors group">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-sm font-medium ${ACTION_COLORS[log.action] ?? 'text-foreground'}`}>
                        {ACTION_LABELS[log.action] ?? log.action}
                      </span>
                      <span className="text-sm text-foreground">— {log.targetLabel}</span>
                      {log.isTampered && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
                          <AlertTriangle size={12} /> Tampered
                        </span>
                      )}
                      {!log.isTampered && log.entryHash && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
                          <Lock size={12} /> Verified
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      by {log.adminName}
                      {log.note && <span> · {log.note}</span>}
                      {log.entryHash && (
                        <span className="ml-2 font-mono text-[10px] opacity-70" title={log.entryHash}>
                          {log.entryHash.substring(0, 8)}...
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-muted-foreground shrink-0 mt-0.5">
                      {formatTimestamp(log.timestamp)}
                    </span>
                    {log.anchoredAt && (
                      <span className="text-xs text-blue-500 flex items-center gap-1" title={`Anchored: ${new Date(log.anchoredAt).toLocaleString()}`}>
                        <Lock size={12} />
                      </span>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="px-4 py-8 text-center text-muted-foreground text-sm">No logs found</div>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{total} entr{total === 1 ? 'y' : 'ies'}</span>
        <div className="flex items-center gap-2">
          <button
            className="px-3 py-1.5 rounded-lg border border-border disabled:opacity-50"
            disabled={page <= 1 || isLoading}
            onClick={() => setPage((p) => Math.max(p - 1, 1))}
          >
            Previous
          </button>
          <span>Page {page} of {totalPages}</span>
          <button
            className="px-3 py-1.5 rounded-lg border border-border disabled:opacity-50"
            disabled={page >= totalPages || isLoading}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

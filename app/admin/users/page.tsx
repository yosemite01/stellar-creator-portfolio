'use client';

import { useState, useEffect, useMemo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Search, UserCheck, UserX, Trash2, FlagOff,
} from 'lucide-react';
import {
  changeUserRole,
  suspendUser,
  unsuspendUser,
  deleteUser,
  getUsersSummary,
} from '@/app/admin/actions';
import { performStepUp } from '@/lib/auth/webauthn-client';
import { KYCReviewPanel } from '@/components/admin/kyc-review-panel';
import { Role } from '@/lib/generated/prisma/browser';
import { StatusBadge } from '@/components/ui/status-badge';

const ROLES: Role[] = ['ADMIN', 'CLIENT', 'CREATOR', 'USER'];

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  /** Moderation removed content they own; kept off the leaderboard. */
  flagged: boolean;
  joinedAt: string;
  bounties: number;
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadUsers();
  }, [search, roleFilter, statusFilter]);

  async function loadUsers() {
    try {
      setLoading(true);
      const data = await getUsersSummary(
        search || undefined,
        roleFilter,
        statusFilter,
      );
      setUsers(data as AdminUser[]);
    } catch (error) {
      console.error('Failed to load users:', error);
      notify('Failed to load users');
    } finally {
      setLoading(false);
    }
  }

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }

  const filtered = useMemo(() => users, [users]);

  async function handleSuspendUser(user: AdminUser) {
    try {
      const reason = prompt('Enter suspension reason:');
      if (!reason) return;
      // The server action requires a fresh ACCOUNT_SUSPENSION step-up (#1904).
      await performStepUp('ACCOUNT_SUSPENSION');
      await suspendUser(user.id, reason);
      notify(`${user.name} suspended.`);
      await loadUsers();
    } catch (error) {
      notify(`Error: ${error instanceof Error ? error.message : 'Failed to suspend user'}`);
    }
  }

  async function handleUnsuspendUser(user: AdminUser) {
    try {
      await unsuspendUser(user.id);
      notify(`${user.name} activated.`);
      await loadUsers();
    } catch (error) {
      notify(`Error: ${error instanceof Error ? error.message : 'Failed to activate user'}`);
    }
  }

  async function handleUnflagUser(user: AdminUser) {
    if (!confirm(`Clear the moderation flag on ${user.name}? They will appear on the leaderboard again.`)) return;
    try {
      await performStepUp('ACCOUNT_SUSPENSION');
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/unflag`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? 'Failed to clear flag');
      }
      notify(`${user.name} unflagged.`);
      await loadUsers();
    } catch (error) {
      notify(`Error: ${error instanceof Error ? error.message : 'Failed to clear flag'}`);
    }
  }

  async function handleDeleteUser(user: AdminUser) {
    if (!confirm(`Delete ${user.name}? This cannot be undone.`)) return;
    try {
      await deleteUser(user.id);
      notify(`${user.name} deleted.`);
      await loadUsers();
    } catch (error) {
      notify(`Error: ${error instanceof Error ? error.message : 'Failed to delete user'}`);
    }
  }

  async function handleChangeRole(user: AdminUser, role: Role) {
    try {
      if (role === 'ADMIN') {
        const confirm_msg = `Promote ${user.name} to ADMIN? This requires careful consideration.`;
        if (!confirm(confirm_msg)) return;
      }
      // The server action requires a fresh WebAuthn step-up (ROLE_PROMOTION);
      // run the security-key ceremony first so it sets the step-up cookie.
      await performStepUp('ROLE_PROMOTION');
      await changeUserRole(user.id, role);
      notify(`${user.name} role updated to ${role}.`);
      await loadUsers();
    } catch (error) {
      notify(`Error: ${error instanceof Error ? error.message : 'Failed to change role'}`);
    }
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function bulkSuspend() {
    const reason = prompt('Enter suspension reason for all selected users:');
    if (!reason) return;

    try {
      const targets = users.filter((u) => selected.has(u.id));
      // One step-up covers the batch (the proof is valid for five minutes).
      await performStepUp('ACCOUNT_SUSPENSION');
      for (const user of targets) {
        await suspendUser(user.id, reason);
      }
      setSelected(new Set());
      notify(`${targets.length} users suspended.`);
      await loadUsers();
    } catch (error) {
      notify(`Error: ${error instanceof Error ? error.message : 'Bulk suspend failed'}`);
    }
  }

  async function bulkDelete() {
    if (!confirm(`Delete ${selected.size} users? This cannot be undone.`)) return;

    try {
      const targets = users.filter((u) => selected.has(u.id));
      for (const user of targets) {
        await deleteUser(user.id);
      }
      setSelected(new Set());
      notify(`${targets.length} users deleted.`);
      await loadUsers();
    } catch (error) {
      notify(`Error: ${error instanceof Error ? error.message : 'Bulk delete failed'}`);
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold mb-1">User Management</h1>
        <p className="text-muted-foreground text-sm">{users.length} total users</p>
      </div>

      {toast && (
        <div className="px-4 py-3 rounded-lg bg-primary/10 text-primary text-sm border border-primary/20">{toast}</div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-48">
          <Search size={15} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search users..." aria-label="Search users" className="pl-9 h-9" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select
          className="h-9 px-3 rounded-md border border-input bg-background text-sm"
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
        >
          <option value="All">All Roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <select
          className="h-9 px-3 rounded-md border border-input bg-background text-sm"
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="All">All Status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div className="flex items-center gap-3 px-4 py-2 rounded-lg bg-secondary border border-border text-sm">
          <span className="font-medium">{selected.size} selected</span>
          <Button size="sm" variant="outline" onClick={bulkSuspend}>Suspend all</Button>
          <Button size="sm" variant="destructive" onClick={bulkDelete}>Delete all</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-xs">
                  <th className="px-4 py-3 text-left w-8">
                    <input type="checkbox" aria-label="Select all users" onChange={(e) => setSelected(e.target.checked ? new Set(filtered.map((u) => u.id)) : new Set())} />
                  </th>
                  <th className="px-4 py-3 text-left">User</th>
                  <th className="px-4 py-3 text-left">Role</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-left">Joined</th>
                  <th className="px-4 py-3 text-left">Bounties</th>
                  <th className="px-4 py-3 text-left">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <tr key={i} className="border-b border-border">
                      {Array.from({ length: 7 }).map((__, j) => (
                        <td key={j} className="px-4 py-3">
                          <div className="h-4 w-full max-w-[120px] rounded bg-muted animate-pulse" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                      No users found.
                    </td>
                  </tr>
                ) : (
                  filtered.map((user) => (
                    <tr key={user.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${user.name}`}
                          checked={selected.has(user.id)}
                          onChange={() => toggleSelect(user.id)}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{user.name}</div>
                        <div className="text-xs text-muted-foreground">{user.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          className="h-8 px-2 rounded-md border border-input bg-background text-xs"
                          aria-label={`Role for ${user.name}`}
                          value={user.role}
                          onChange={(e) => handleChangeRole(user, e.target.value as Role)}
                        >
                          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={user.status} />
                          {user.flagged && (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-600" title="Moderation removed content this user owns; hidden from the leaderboard">
                              Flagged
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {new Date(user.joinedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">{user.bounties}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          {user.status === 'suspended' ? (
                            <Button size="sm" variant="ghost" onClick={() => handleUnsuspendUser(user)} aria-label={`Activate ${user.name}`}>
                              <UserCheck size={14} />
                            </Button>
                          ) : (
                            <Button size="sm" variant="ghost" onClick={() => handleSuspendUser(user)} aria-label={`Suspend ${user.name}`}>
                              <UserX size={14} />
                            </Button>
                          )}
                          {user.flagged && (
                            <Button size="sm" variant="ghost" onClick={() => handleUnflagUser(user)} aria-label={`Clear flag on ${user.name}`}>
                              <FlagOff size={14} />
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => handleDeleteUser(user)} aria-label={`Delete ${user.name}`}>
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <KYCReviewPanel />
    </div>
  );
}

'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Bell,
  Briefcase,
  Check,
  CheckCheck,
  CircleDollarSign,
  Flag,
  Info,
  MessageSquare,
  UserCheck,
  X,
} from 'lucide-react';
import { useWebSocket } from '@/hooks/useWebSocket';
import { formatDate } from '@/lib/utils';
import {
  groupByDay,
  normalizeList,
  normalizeNotification,
  upsertNotification,
  type CenterNotification,
  type NotificationKind,
} from '@/lib/notifications/normalize';

const KIND_ICON: Record<NotificationKind, React.ReactNode> = {
  application: <UserCheck size={16} className="text-teal-500" aria-hidden="true" />,
  milestone: <Flag size={16} className="text-amber-500" aria-hidden="true" />,
  payment: <CircleDollarSign size={16} className="text-emerald-500" aria-hidden="true" />,
  dispute: <AlertTriangle size={16} className="text-red-500" aria-hidden="true" />,
  message: <MessageSquare size={16} className="text-blue-500" aria-hidden="true" />,
  bounty: <Briefcase size={16} className="text-indigo-500" aria-hidden="true" />,
  info: <Info size={16} className="text-muted-foreground" aria-hidden="true" />,
};

/** Poll as a fallback when the realtime socket isn't connected. */
export const POLL_MS = 60_000;

export function formatRelativeTime(date: Date, now = Date.now()): string {
  const diffSec = Math.floor((now - date.getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return formatDate(date, 'default');
}

async function fetchNotifications(): Promise<CenterNotification[] | null> {
  try {
    const res = await fetch('/api/notifications?limit=30', { credentials: 'same-origin' });
    if (!res.ok) return null;
    return normalizeList(await res.json());
  } catch {
    return null;
  }
}

const markAsRead = (id: string) =>
  fetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH', credentials: 'same-origin' }).catch(() => undefined);
const markAllAsRead = () =>
  fetch('/api/notifications/read-all', { method: 'PATCH', credentials: 'same-origin' }).catch(() => undefined);

type Tab = 'all' | 'unread';

export function NotificationCenter() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [notifications, setNotifications] = useState<CenterNotification[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('all');
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(true);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const refresh = useCallback(async () => {
    const list = await fetchNotifications();
    if (list === null) {
      setSignedIn(false);
      return;
    }
    setSignedIn(true);
    setNotifications(list);
  }, []);

  useEffect(() => {
    void refresh();
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    setWsUrl(`${protocol}//${window.location.host}/api/ws`);
  }, [refresh]);

  const { isConnected } = useWebSocket({
    url: wsUrl ?? '',
    onMessage: (message) => {
      if (message.type !== 'notification:created') return;
      const n = normalizeNotification(message.data);
      if (n) setNotifications((prev) => upsertNotification(prev, n));
    },
  });

  // Fallback polling while the socket is down and the tab is visible.
  useEffect(() => {
    if (isConnected || !signedIn) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [isConnected, signedIn, refresh]);

  // Refresh when opening so the list is current.
  useEffect(() => {
    if (isOpen) void refresh();
  }, [isOpen, refresh]);

  const close = useCallback((returnFocus = true) => {
    setIsOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onPointer = (event: MouseEvent) => {
      const t = event.target as Node;
      if (!panelRef.current?.contains(t) && !triggerRef.current?.contains(t)) close(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, close]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const groups = useMemo(
    () => groupByDay((tab === 'unread' ? notifications.filter((n) => !n.read) : notifications).slice(0, 30)),
    [notifications, tab],
  );

  const handleMarkAsRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    void markAsRead(id);
  }, []);

  const handleMarkAllAsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    void markAllAsRead();
  }, []);

  const open = useCallback(
    (n: CenterNotification) => {
      if (!n.read) handleMarkAsRead(n.id);
      if (n.href) {
        close(false);
        router.push(n.href);
      }
    },
    [handleMarkAsRead, close, router],
  );

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((o) => !o)}
        className="relative inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary/40 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={isOpen}
        aria-controls="notification-panel"
        aria-haspopup="dialog"
      >
        <Bell size={20} aria-hidden="true" />
        {unreadCount > 0 && (
          <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            ref={panelRef}
            id="notification-panel"
            role="dialog"
            aria-label="Notifications"
            initial={reduceMotion ? false : { opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-x-2 top-16 z-50 overflow-hidden rounded-xl border border-border bg-background shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[380px]"
          >
            <div className="flex items-center justify-between border-b border-border p-3">
              <h2 className="text-sm font-semibold text-foreground">Notifications</h2>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllAsRead}
                    className="rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-secondary/40 hover:text-foreground"
                  >
                    <CheckCheck size={14} className="mr-1 inline" aria-hidden="true" />
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => close()}
                  className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary/40 hover:text-foreground"
                  aria-label="Close notifications"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div role="tablist" aria-label="Filter notifications" className="flex gap-1 border-b border-border px-3 py-2">
              {(['all', 'unread'] as Tab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary/40'}`}
                >
                  {t === 'all' ? 'All' : `Unread${unreadCount ? ` (${unreadCount})` : ''}`}
                </button>
              ))}
              <span className="ml-auto self-center text-[10px] text-muted-foreground" title={isConnected ? 'Live updates on' : 'Checking every minute'}>
                {isConnected ? '● Live' : '○ Polling'}
              </span>
            </div>

            <div className="max-h-[min(420px,60vh)] overflow-y-auto">
              {!signedIn ? (
                <p className="px-4 py-12 text-center text-sm text-muted-foreground">Sign in to see your notifications.</p>
              ) : groups.length === 0 ? (
                <div className="px-4 py-12 text-center">
                  <Bell size={32} className="mx-auto mb-2 text-muted-foreground/40" aria-hidden="true" />
                  <p className="text-sm text-muted-foreground">
                    {tab === 'unread' ? "You're all caught up" : 'No notifications yet'}
                  </p>
                </div>
              ) : (
                groups.map(([label, items]) => (
                  <section key={label} aria-label={label}>
                    <h3 className="sticky top-0 bg-muted/80 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur">
                      {label}
                    </h3>
                    <ul className="divide-y divide-border">
                      {items.map((n) => (
                        <li key={n.id} className={`group flex gap-2 p-3 transition-colors hover:bg-secondary/30 ${n.read ? '' : 'bg-primary/5'}`}>
                          <button
                            type="button"
                            onClick={() => open(n)}
                            className="flex min-w-0 flex-1 gap-3 rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="mt-0.5 shrink-0">{KIND_ICON[n.kind]}</span>
                            <span className="min-w-0 flex-1">
                              <span className={`block truncate text-sm leading-tight ${n.read ? 'font-medium text-muted-foreground' : 'font-semibold text-foreground'}`}>
                                {!n.read && <span className="sr-only">Unread: </span>}
                                {n.title}
                              </span>
                              {n.body && <span className="mt-0.5 block text-xs text-muted-foreground line-clamp-2">{n.body}</span>}
                              <time dateTime={n.createdAt.toISOString()} className="mt-1 block text-[10px] text-muted-foreground/70">
                                {formatRelativeTime(n.createdAt)}
                              </time>
                            </span>
                          </button>
                          {!n.read && (
                            <button
                              type="button"
                              onClick={() => handleMarkAsRead(n.id)}
                              className="shrink-0 self-start rounded p-1 text-muted-foreground opacity-60 hover:text-primary hover:opacity-100 focus-visible:opacity-100"
                              aria-label={`Mark "${n.title}" as read`}
                            >
                              <Check size={14} aria-hidden="true" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

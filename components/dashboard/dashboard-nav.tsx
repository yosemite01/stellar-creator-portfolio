'use client';

import Link from '@/components/ui/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

/** Every page under the signed-in workspace, so none is reachable only by URL. */
export const DASHBOARD_NAV_ITEMS = [
  { href: '/dashboard/bounties', label: 'My bounties' },
  { href: '/dashboard/escrows', label: 'Escrows' },
  { href: '/dashboard/earnings', label: 'Earnings' },
  { href: '/dashboard/files', label: 'Files' },
  { href: '/dashboard/api-keys', label: 'API keys' },
  { href: '/messages', label: 'Messages' },
  { href: '/profile/edit', label: 'Profile' },
  { href: '/profile/analytics', label: 'Analytics' },
] as const;

export function DashboardNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Dashboard" className="border-b border-border bg-background">
      <ul className="page-container flex gap-1 overflow-x-auto py-2">
        {DASHBOARD_NAV_ITEMS.map((item) => {
          const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium transition-colors',
                  active
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

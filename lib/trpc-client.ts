/**
 * tRPC client for the Next.js app.
 *
 * Per ADR 0001 (docs/adr/0001-api-style.md), tRPC is the default API style for
 * new endpoints consumed by the app. Add new procedures to
 * `server/api/router.ts` and call them through this client rather than adding
 * new REST routes under `app/api/**`.
 *
 * Auth rides on the NextAuth session cookie, which same-origin requests to
 * /api/trpc send automatically.
 */
import { createTRPCReact } from '@trpc/react-query';
import { httpBatchLink } from '@trpc/client';
import { QueryClient } from '@tanstack/react-query';
import type { AppRouter } from '@/server/api/router';

export const trpc = createTRPCReact<AppRouter>();

export type TrpcClient = typeof trpc;

function getBaseUrl() {
  if (typeof window !== 'undefined') return '';
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return `http://localhost:${process.env.PORT ?? 3000}`;
}

export const trpcClient = trpc.createClient({
  links: [httpBatchLink({ url: `${getBaseUrl()}/api/trpc` })],
});

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      retry: (failureCount, error: unknown) => {
        // Don't retry 4xx responses.
        const status = (error as { data?: { httpStatus?: number } } | null)?.data?.httpStatus;
        if (status !== undefined && status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
    },
    mutations: { retry: false },
  },
});

export type { AppRouter };

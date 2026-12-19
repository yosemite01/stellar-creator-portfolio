/**
 * tRPC client for the Next.js app.
 *
 * Per ADR 0001 (docs/adr/0001-api-style.md), tRPC is the default API style for
 * new endpoints consumed by the app. Add new procedures to
 * `server/api/router.ts` and call them through this client rather than adding
 * new REST routes under `app/api/**`.
 */
import { createTRPCReact } from "@trpc/react-query";
import type { AppRouter } from "@/server/api/router";

export const trpc = createTRPCReact<AppRouter>();

export type TrpcClient = typeof trpc;

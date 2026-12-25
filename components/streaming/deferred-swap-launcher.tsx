'use client';

import { SwapLauncher } from '@/components/payments/swap-launcher';

/**
 * Header entry point for the swap UI. The button renders with the page (so the
 * header does not shift after hydration); the modal itself is loaded on first
 * click inside SwapLauncher.
 */
export function DeferredSwapLauncher() {
  return <SwapLauncher />;
}

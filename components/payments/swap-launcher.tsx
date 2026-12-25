'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Button } from '@/components/ui/button';
import { ArrowLeftRight } from 'lucide-react';

// The swap modal (and the cross-chain SDK it pulls in) is fetched on the first
// click, not with the header.
const CrossChainSwapModal = dynamic(
  () => import('@/components/payments/cross-chain-swap-modal').then((m) => m.CrossChainSwapModal),
  { ssr: false },
);

export function SwapLauncher() {
  const [open, setOpen] = useState(false);
  const [requested, setRequested] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="gap-1.5 hidden lg:flex"
        onClick={() => {
          setRequested(true);
          setOpen(true);
        }}
      >
        <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
        Bridge
      </Button>
      {requested && <CrossChainSwapModal open={open} onClose={() => setOpen(false)} />}
    </>
  );
}

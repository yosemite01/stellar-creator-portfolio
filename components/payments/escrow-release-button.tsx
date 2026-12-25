'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { LiveRegion } from '@/lib/accessibility';
import { releaseEscrow, ApiClientError } from '@/lib/api-client';
import { generateIdempotencyKey } from '@/lib/payments/idempotency-key';
import { getExplorerTxUrl, type StellarNetwork } from '@/lib/stellar/explorer';
import { CheckCircle, Loader2, ExternalLink } from 'lucide-react';

interface Props {
  escrowId: string;
  authorizerAddress: string;
  /** Optional release amount shown in the confirmation dialog. */
  amount?: number | string;
  /** Asset/currency label paired with `amount` (defaults to `USDC`). */
  currency?: string;
  /** Optional recipient label or wallet address shown in the confirmation dialog. */
  recipientLabel?: string;
  /** Stellar network used for the transaction explorer link (defaults to `testnet`). */
  network?: StellarNetwork;
  /** Caller-supplied idempotency key; when omitted, one is generated per release intent. */
  idempotencyKey?: string;
  disabled?: boolean;
  onReleased?: (txHash: string) => void;
}

type State = 'idle' | 'submitting' | 'success' | 'error';

function formatAmount(amount: number | string, currency: string): string {
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    return `${amount.toLocaleString(undefined, { maximumFractionDigits: 7 })} ${currency}`;
  }
  return `${amount} ${currency}`;
}

export function EscrowReleaseButton({
  escrowId,
  authorizerAddress,
  amount,
  currency = 'USDC',
  recipientLabel,
  network = 'testnet',
  idempotencyKey: externalKey,
  disabled,
  onReleased,
}: Props) {
  const [state, setState] = useState<State>('idle');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [txHash, setTxHash] = useState('');
  const [error, setError] = useState('');

  // Synchronous ref guard prevents double submits within the same render tick.
  const inFlightRef = useRef(false);
  // Stable key reused across retries of the same failed release attempt.
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [escrowId]);

  function getOrCreateIdempotencyKey(): string {
    if (externalKey) return externalKey;
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey(`escrow-release-${escrowId}`);
    }
    return idempotencyKeyRef.current;
  }

  function handleOpenConfirm() {
    if (disabled || state === 'submitting' || inFlightRef.current) return;
    if (!authorizerAddress.trim()) {
      setError('Wallet address required to release escrow.');
      setState('error');
      return;
    }
    setError('');
    setConfirmOpen(true);
  }

  async function handleConfirmRelease() {
    if (inFlightRef.current || state === 'submitting') return;

    if (!authorizerAddress.trim()) {
      setConfirmOpen(false);
      setError('Wallet address required to release escrow.');
      setState('error');
      return;
    }

    inFlightRef.current = true;
    setState('submitting');
    setError('');
    setConfirmOpen(false);

    const key = getOrCreateIdempotencyKey();

    try {
      const result = await releaseEscrow(escrowId, authorizerAddress, {
        idempotencyKey: key,
      });
      setTxHash(result.txHash);
      idempotencyKeyRef.current = null;
      setState('success');
      onReleased?.(result.txHash);
    } catch (err) {
      setState('error');
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Failed to release escrow. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
    }
  }

  if (state === 'success') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col gap-2"
        data-testid="release-success"
      >
        <div className="flex items-center gap-2 text-green-600 dark:text-green-400 text-sm font-medium">
          <CheckCircle size={16} aria-hidden="true" />
          Funds released successfully
        </div>
        {txHash && (
          <a
            href={getExplorerTxUrl(txHash, { network })}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            View transaction <ExternalLink size={11} aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  const isPending = state === 'submitting';
  const amountDisplay = amount !== undefined ? formatAmount(amount, currency) : null;

  return (
    <div className="flex flex-col gap-1.5">
      <Button
        type="button"
        onClick={handleOpenConfirm}
        disabled={disabled || isPending}
        aria-busy={isPending}
        variant="default"
        data-testid="release-button"
      >
        {isPending ? (
          <>
            <Loader2 size={15} className="mr-2 animate-spin" aria-hidden="true" />
            Releasing…
          </>
        ) : (
          'Release Funds'
        )}
      </Button>

      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!isPending) setConfirmOpen(open);
        }}
      >
        <AlertDialogContent data-testid="release-confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm escrow release</AlertDialogTitle>
            <AlertDialogDescription>
              This action permanently releases escrowed funds on Stellar and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <dl className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-1.5">
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Escrow ID</dt>
              <dd className="font-mono font-medium">{escrowId}</dd>
            </div>
            {amountDisplay && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Amount</dt>
                <dd className="font-semibold tabular-nums" data-testid="release-confirm-amount">
                  {amountDisplay}
                </dd>
              </div>
            )}
            {recipientLabel && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Recipient</dt>
                <dd className="font-mono truncate max-w-[220px]">{recipientLabel}</dd>
              </div>
            )}
          </dl>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending} data-testid="cancel-release-button">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={isPending}
              aria-busy={isPending}
              data-testid="confirm-release-button"
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmRelease();
              }}
            >
              Confirm Release
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {isPending && (
        <LiveRegion message="Submitting escrow payout transaction on Stellar…" role="status" />
      )}
      {state === 'error' && error && (
        <p role="alert" aria-live="assertive" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

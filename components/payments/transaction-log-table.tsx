'use client';

import {
  ExternalLink,
  Clock,
  CheckCircle,
  XCircle,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { EscrowTransactionResponse, EscrowOperation } from '@/lib/api-models';
import {
  getExplorerNetworkLabel,
  getExplorerTxUrl,
  type StellarNetwork,
} from '@/lib/stellar/explorer';

export interface TransactionLogEntry extends EscrowTransactionResponse {
  fee?: number;
  feeToken?: string;
  network?: StellarNetwork;
}

export interface TransactionLogPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages?: number;
}

const STATUS_ICON: Record<EscrowTransactionResponse['status'], React.ReactNode> = {
  confirmed: <CheckCircle size={14} className="text-green-500" aria-hidden="true" />,
  pending: <Clock size={14} className="text-yellow-500" aria-hidden="true" />,
  failed: <XCircle size={14} className="text-red-500" aria-hidden="true" />,
};

const OP_LABEL: Record<EscrowOperation, string> = {
  deposit: 'Deposit',
  release: 'Release',
  refund: 'Refund',
  dispute: 'Dispute',
};

const OP_COLOR: Record<EscrowOperation, string> = {
  deposit: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
  release: 'bg-green-500/15 text-green-700 dark:text-green-400',
  refund: 'bg-orange-500/15 text-orange-700 dark:text-orange-400',
  dispute: 'bg-red-500/15 text-red-600 dark:text-red-400',
};

interface Props {
  transactions: TransactionLogEntry[];
  /** Default Stellar network used when constructing explorer links. */
  network?: StellarNetwork;
  /** Optional explicit explorer base URL (overrides `network`). */
  explorerBase?: string;
  /** Server-side pagination metadata. Rows are rendered as provided without client slicing. */
  pagination?: TransactionLogPagination;
  /** Called with the target 1-based page number when the user navigates pages. */
  onPageChange?: (page: number) => void;
  /** Disables pagination controls and marks the table region busy while fetching. */
  isLoading?: boolean;
}

function formatTxHash(txHash: string): string {
  if (txHash.length <= 14) return txHash;
  return `${txHash.slice(0, 8)}…${txHash.slice(-6)}`;
}

export function TransactionLogTable({
  transactions,
  network = 'testnet',
  explorerBase,
  pagination,
  onPageChange,
  isLoading = false,
}: Props) {
  if (transactions.length === 0 && !isLoading) {
    return (
      <div
        role="status"
        className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-2"
      >
        <AlertCircle size={32} className="opacity-40" aria-hidden="true" />
        <p className="text-sm">No transactions yet.</p>
      </div>
    );
  }

  const totalPages = pagination
    ? Math.max(1, pagination.totalPages ?? Math.ceil(pagination.total / Math.max(1, pagination.pageSize)))
    : 1;
  const currentPage = pagination ? Math.min(Math.max(1, pagination.page), totalPages) : 1;
  const rangeStart = pagination && pagination.total > 0 ? (currentPage - 1) * pagination.pageSize + 1 : 0;
  const rangeEnd = pagination && pagination.total > 0
    ? Math.min(currentPage * pagination.pageSize, pagination.total)
    : 0;
  const showPagination = Boolean(pagination && onPageChange);

  return (
    <div className="space-y-3">
      <div
        className="overflow-x-auto rounded-lg border border-border"
        aria-busy={isLoading}
      >
        <table className="w-full text-sm">
          <caption className="sr-only">Escrow transaction history</caption>
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              <th scope="col" className="px-4 py-3">Operation</th>
              <th scope="col" className="px-4 py-3">Escrow ID</th>
              <th scope="col" className="px-4 py-3">Tx Hash</th>
              <th scope="col" className="px-4 py-3">Status</th>
              <th scope="col" className="px-4 py-3">Fee</th>
              <th scope="col" className="px-4 py-3">Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && transactions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground text-sm">
                  Loading transactions…
                </td>
              </tr>
            ) : (
              transactions.map((tx) => {
                const txNetwork = tx.network ?? network;
                const networkLabel = getExplorerNetworkLabel(txNetwork);
                const href = getExplorerTxUrl(tx.txHash, {
                  network: txNetwork,
                  explorerBase: tx.network ? undefined : explorerBase,
                });
                return (
                  <tr
                    key={`${tx.escrowId}-${tx.txHash}`}
                    className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${OP_COLOR[tx.operation]}`}>
                        {OP_LABEL[tx.operation]}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                      {tx.escrowId}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-network={networkLabel}
                        aria-label={`View transaction ${tx.txHash.slice(0, 8)} on Stellar explorer (${networkLabel}, opens in new tab)`}
                        className="inline-flex items-center gap-1 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                      >
                        {formatTxHash(tx.txHash)}
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 capitalize">
                        {STATUS_ICON[tx.status]}
                        {tx.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {tx.fee != null ? `${tx.fee} ${tx.feeToken ?? 'XLM'}` : '—'}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                      {new Date(tx.timestamp).toLocaleString()}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {showPagination && pagination && onPageChange && (
        <nav
          aria-label="Transaction history pagination"
          className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground"
        >
          <p aria-live="polite" data-testid="tx-pagination-summary">
            {pagination.total === 0
              ? 'Showing 0 transactions'
              : `Showing ${rangeStart}–${rangeEnd} of ${pagination.total} transactions`}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLoading || currentPage <= 1}
              onClick={() => onPageChange(currentPage - 1)}
              aria-label="Previous page"
              data-testid="tx-page-prev"
            >
              <ChevronLeft size={14} className="mr-1" aria-hidden="true" />
              Previous
            </Button>
            <span className="tabular-nums px-1" data-testid="tx-page-indicator">
              Page {currentPage} of {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLoading || currentPage >= totalPages}
              onClick={() => onPageChange(currentPage + 1)}
              aria-label="Next page"
              data-testid="tx-page-next"
            >
              Next
              <ChevronRight size={14} className="ml-1" aria-hidden="true" />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}

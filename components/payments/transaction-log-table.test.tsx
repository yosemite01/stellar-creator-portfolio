import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { TransactionLogTable, type TransactionLogEntry } from '@/components/payments/transaction-log-table';

const base: TransactionLogEntry[] = [
  {
    escrowId: '1',
    txHash: 'abc123def456xyz789',
    operation: 'deposit',
    status: 'confirmed',
    timestamp: '2026-04-23T12:00:00Z',
    fee: 0.00001,
    feeToken: 'XLM',
  },
  {
    escrowId: '1',
    txHash: 'release789xyz000aaa',
    operation: 'release',
    status: 'pending',
    timestamp: '2026-04-23T13:00:00Z',
  },
  {
    escrowId: '2',
    txHash: 'refund000aaabbbccc',
    operation: 'refund',
    status: 'failed',
    timestamp: '2026-04-23T14:00:00Z',
    fee: 0.00001,
    feeToken: 'XLM',
  },
  {
    escrowId: '3',
    txHash: 'dispute111bbbcccddd',
    operation: 'dispute',
    status: 'pending',
    timestamp: '2026-04-23T15:00:00Z',
  },
];

describe('TransactionLogTable', () => {
  it('renders empty state when no transactions', () => {
    render(<TransactionLogTable transactions={[]} />);
    expect(screen.getByText(/no transactions yet/i)).toBeTruthy();
  });

  it('renders a row for each transaction', () => {
    render(<TransactionLogTable transactions={base} />);
    expect(screen.getAllByRole('row').length).toBe(base.length + 1); // +1 for header
  });

  it('renders operation labels correctly', () => {
    render(<TransactionLogTable transactions={base} />);
    expect(screen.getByText('Deposit')).toBeTruthy();
    expect(screen.getByText('Release')).toBeTruthy();
    expect(screen.getByText('Refund')).toBeTruthy();
    expect(screen.getByText('Dispute')).toBeTruthy();
  });

  it('renders truncated tx hash with explorer link', () => {
    render(<TransactionLogTable transactions={[base[0]]} />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toContain(base[0].txHash);
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('renders fee when provided', () => {
    render(<TransactionLogTable transactions={[base[0]]} />);
    expect(screen.getByText('0.00001 XLM')).toBeTruthy();
  });

  it('renders dash when fee is absent', () => {
    render(<TransactionLogTable transactions={[base[1]]} />);
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('renders status text for each row', () => {
    render(<TransactionLogTable transactions={base} />);
    expect(screen.getAllByText('confirmed').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('pending').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('failed')).toBeTruthy();
  });

  it('uses custom explorerBase for links', () => {
    render(
      <TransactionLogTable
        transactions={[base[0]]}
        explorerBase="https://stellar.expert/explorer/mainnet/tx"
      />,
    );
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toContain('mainnet');
  });

  it('renders escrow IDs', () => {
    render(<TransactionLogTable transactions={base} />);
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('builds explorer links per network', () => {
    render(<TransactionLogTable transactions={[base[0]]} network="mainnet" />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe(
      `https://stellar.expert/explorer/public/tx/${base[0].txHash}`,
    );
    expect(link.getAttribute('data-network')).toBe('mainnet');
  });

  it('supports futurenet explorer links', () => {
    render(<TransactionLogTable transactions={[base[0]]} network="futurenet" />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe(
      `https://stellar.expert/explorer/futurenet/tx/${base[0].txHash}`,
    );
  });

  it('uses per-entry network over table default network and explorerBase', () => {
    const entries: TransactionLogEntry[] = [
      { ...base[0], network: 'mainnet' },
      { ...base[1], network: 'futurenet' },
    ];
    render(
      <TransactionLogTable
        transactions={entries}
        network="testnet"
        explorerBase="https://stellar.expert/explorer/testnet/tx"
      />,
    );
    const links = screen.getAllByRole('link');
    expect(links[0].getAttribute('href')).toBe(
      `https://stellar.expert/explorer/public/tx/${base[0].txHash}`,
    );
    expect(links[1].getAttribute('href')).toBe(
      `https://stellar.expert/explorer/futurenet/tx/${base[1].txHash}`,
    );
  });

  it('trims trailing slash from custom explorerBase', () => {
    render(
      <TransactionLogTable
        transactions={[base[0]]}
        explorerBase="https://custom.explorer/tx///"
      />,
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      `https://custom.explorer/tx/${base[0].txHash}`,
    );
  });

  it('renders server pagination controls and invokes onPageChange', () => {
    const onPageChange = vi.fn();
    render(
      <TransactionLogTable
        transactions={base.slice(0, 2)}
        pagination={{ page: 2, pageSize: 2, total: 6 }}
        onPageChange={onPageChange}
      />,
    );

    expect(screen.getByTestId('tx-pagination-summary').textContent).toBe(
      'Showing 3–4 of 6 transactions',
    );
    expect(screen.getByTestId('tx-page-indicator').textContent).toBe('Page 2 of 3');

    fireEvent.click(screen.getByTestId('tx-page-prev'));
    expect(onPageChange).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByTestId('tx-page-next'));
    expect(onPageChange).toHaveBeenCalledWith(3);
  });

  it('disables Previous on first page and Next on last page', () => {
    const onPageChange = vi.fn();
    const { rerender } = render(
      <TransactionLogTable
        transactions={base.slice(0, 2)}
        pagination={{ page: 1, pageSize: 2, total: 4 }}
        onPageChange={onPageChange}
      />,
    );

    expect((screen.getByTestId('tx-page-prev') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('tx-page-next') as HTMLButtonElement).disabled).toBe(false);

    rerender(
      <TransactionLogTable
        transactions={base.slice(2, 4)}
        pagination={{ page: 2, pageSize: 2, total: 4 }}
        onPageChange={onPageChange}
      />,
    );

    expect((screen.getByTestId('tx-page-prev') as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId('tx-page-next') as HTMLButtonElement).disabled).toBe(true);
  });

  it('disables pagination buttons and renders loading state when isLoading is true', () => {
    const onPageChange = vi.fn();
    render(
      <TransactionLogTable
        transactions={[]}
        isLoading
        pagination={{ page: 2, pageSize: 10, total: 30 }}
        onPageChange={onPageChange}
      />,
    );

    expect(screen.getByText(/loading transactions/i)).toBeTruthy();
    expect((screen.getByTestId('tx-page-prev') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('tx-page-next') as HTMLButtonElement).disabled).toBe(true);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';

vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-client')>();
  return {
    ...actual,
    releaseEscrow: vi.fn(),
  };
});

import { EscrowReleaseButton } from '@/components/payments/escrow-release-button';
import { releaseEscrow, ApiClientError } from '@/lib/api-client';

const mockRelease = releaseEscrow as ReturnType<typeof vi.fn>;

function openAndConfirm() {
  fireEvent.click(screen.getByTestId('release-button'));
  fireEvent.click(screen.getByTestId('confirm-release-button'));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('EscrowReleaseButton', () => {
  it('renders the release button', () => {
    render(<EscrowReleaseButton escrowId="1" authorizerAddress="GPAYER123" />);
    expect(screen.getByTestId('release-button')).toBeTruthy();
    expect(screen.getByText('Release Funds')).toBeTruthy();
  });

  it('is disabled when disabled prop is true', () => {
    render(<EscrowReleaseButton escrowId="1" authorizerAddress="GPAYER123" disabled />);
    const btn = screen.getByTestId('release-button') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it('opens confirmation dialog showing escrow ID, amount, and recipient before submitting', () => {
    render(
      <EscrowReleaseButton
        escrowId="esc-42"
        authorizerAddress="GPAYER123"
        amount={1250}
        currency="USDC"
        recipientLabel="GCREATOR789"
      />,
    );

    fireEvent.click(screen.getByTestId('release-button'));
    expect(screen.getByTestId('release-confirm-dialog')).toBeTruthy();
    expect(screen.getByText('esc-42')).toBeTruthy();
    expect(screen.getByTestId('release-confirm-amount').textContent).toMatch(/1,250 USDC/);
    expect(screen.getByText('GCREATOR789')).toBeTruthy();
    expect(mockRelease).not.toHaveBeenCalled();
  });

  it('closes dialog without calling releaseEscrow when cancelled', () => {
    render(<EscrowReleaseButton escrowId="1" authorizerAddress="GPAYER123" amount={500} />);
    fireEvent.click(screen.getByTestId('release-button'));
    fireEvent.click(screen.getByTestId('cancel-release-button'));
    expect(screen.queryByTestId('release-confirm-dialog')).toBeNull();
    expect(mockRelease).not.toHaveBeenCalled();
  });

  it('guards against rapid double clicks so releaseEscrow submits once', async () => {
    mockRelease.mockReturnValue(new Promise(() => {})); // keep pending
    render(<EscrowReleaseButton escrowId="1" authorizerAddress="GPAYER123" amount={500} />);

    fireEvent.click(screen.getByTestId('release-button'));
    const confirmBtn = screen.getByTestId('confirm-release-button');
    // Fire two synchronous clicks before React re-renders disabled state.
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(screen.getByText(/releasing/i)).toBeTruthy());
    expect(mockRelease).toHaveBeenCalledTimes(1);
    expect((screen.getByTestId('release-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows submitting state while request is in flight', async () => {
    mockRelease.mockReturnValue(new Promise(() => {}));
    render(<EscrowReleaseButton escrowId="1" authorizerAddress="GPAYER123" />);
    openAndConfirm();
    await waitFor(() => expect(screen.getByText(/releasing/i)).toBeTruthy());
    expect((screen.getByTestId('release-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows success state after successful release', async () => {
    mockRelease.mockResolvedValue({
      escrowId: '1',
      txHash: 'abc123txhash',
      operation: 'release',
      status: 'confirmed',
      timestamp: '2026-04-23T12:00:00Z',
    });
    render(<EscrowReleaseButton escrowId="1" authorizerAddress="GPAYER123" />);
    openAndConfirm();
    await waitFor(() => expect(screen.getByTestId('release-success')).toBeTruthy());
    expect(screen.getByText(/funds released successfully/i)).toBeTruthy();
  });

  it('shows explorer link using configured network after success', async () => {
    mockRelease.mockResolvedValue({
      escrowId: '1',
      txHash: 'abc123txhash',
      operation: 'release',
      status: 'confirmed',
      timestamp: '2026-04-23T12:00:00Z',
    });
    render(
      <EscrowReleaseButton
        escrowId="1"
        authorizerAddress="GPAYER123"
        network="mainnet"
      />,
    );
    openAndConfirm();
    await waitFor(() => screen.getByRole('link'));
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      'https://stellar.expert/explorer/public/tx/abc123txhash',
    );
  });

  it('calls onReleased callback with txHash on success', async () => {
    const onReleased = vi.fn();
    mockRelease.mockResolvedValue({
      escrowId: '1',
      txHash: 'abc123txhash',
      operation: 'release',
      status: 'confirmed',
      timestamp: '2026-04-23T12:00:00Z',
    });
    render(
      <EscrowReleaseButton
        escrowId="1"
        authorizerAddress="GPAYER123"
        onReleased={onReleased}
      />,
    );
    openAndConfirm();
    await waitFor(() => expect(onReleased).toHaveBeenCalledWith('abc123txhash'));
  });

  it('shows API error message on failure and reuses idempotency key on retry', async () => {
    mockRelease
      .mockRejectedValueOnce(new ApiClientError('SERVICE_UNAVAILABLE', 'Temporary error'))
      .mockResolvedValueOnce({
        escrowId: '1',
        txHash: 'retryhash',
        operation: 'release',
        status: 'confirmed',
        timestamp: '2026-04-23T12:00:00Z',
      });

    render(<EscrowReleaseButton escrowId="1" authorizerAddress="GPAYER123" />);
    openAndConfirm();

    await waitFor(() => screen.getByRole('alert'));
    expect(screen.getByRole('alert').textContent).toMatch(/temporary error/i);
    const firstKey = mockRelease.mock.calls[0][2]?.idempotencyKey as string;
    expect(firstKey).toBeTruthy();

    openAndConfirm();
    await waitFor(() => expect(screen.getByTestId('release-success')).toBeTruthy());
    const secondKey = mockRelease.mock.calls[1][2]?.idempotencyKey as string;
    expect(secondKey).toBe(firstKey);
  });

  it('respects a caller-supplied idempotencyKey', async () => {
    mockRelease.mockResolvedValue({
      escrowId: '42',
      txHash: 'xyz',
      operation: 'release',
      status: 'confirmed',
      timestamp: '2026-04-23T12:00:00Z',
    });
    render(
      <EscrowReleaseButton
        escrowId="42"
        authorizerAddress="GPAYER999"
        idempotencyKey="custom-idem-123"
      />,
    );
    openAndConfirm();
    await waitFor(() =>
      expect(mockRelease).toHaveBeenCalledWith('42', 'GPAYER999', {
        idempotencyKey: 'custom-idem-123',
      }),
    );
  });

  it('shows generic error on unknown failure', async () => {
    mockRelease.mockRejectedValue(new Error('Network down'));
    render(<EscrowReleaseButton escrowId="1" authorizerAddress="GPAYER123" />);
    openAndConfirm();
    await waitFor(() => screen.getByRole('alert'));
    expect(screen.getByRole('alert').textContent).toMatch(/failed to release/i);
  });

  it('shows error when authorizerAddress is empty without opening dialog', async () => {
    render(<EscrowReleaseButton escrowId="1" authorizerAddress="" />);
    fireEvent.click(screen.getByTestId('release-button'));
    await waitFor(() => screen.getByRole('alert'));
    expect(screen.getByRole('alert').textContent).toMatch(/wallet address required/i);
    expect(screen.queryByTestId('release-confirm-dialog')).toBeNull();
    expect(mockRelease).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SlippageToleranceControl } from '@/components/payments/slippage-tolerance-control';

function setup(props: Partial<Parameters<typeof SlippageToleranceControl>[0]> = {}) {
  const onConfirm = vi.fn();
  render(
    <SlippageToleranceControl expectedShares={1000} assetCode="USDC" onConfirm={onConfirm} {...props} />,
  );
  const input = screen.getByLabelText(/max slippage tolerance/i);
  const confirm = screen.getByRole('button', { name: /confirm deposit/i });
  return { onConfirm, input, confirm };
}

describe('SlippageToleranceControl', () => {
  it('confirms with the min shares for a valid tolerance', () => {
    const { onConfirm, input, confirm } = setup();
    fireEvent.change(input, { target: { value: '200' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith(980, 200);
  });

  it('rejects values above the 10% maximum', () => {
    const { onConfirm, input, confirm } = setup();
    fireEvent.change(input, { target: { value: '5000' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/between 0 and 1,000 basis points/i);
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('rejects negative values', () => {
    const { input, confirm } = setup();
    fireEvent.change(input, { target: { value: '-1' } });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(confirm).toBeDisabled();
  });

  it('shows a warning when slippage exceeds 3%', () => {
    setup({ defaultMaxSlippageBps: 500 });
    expect(screen.getByText(/high slippage tolerance/i)).toBeInTheDocument();
  });

  it('does not show a warning at or below 3%', () => {
    setup({ defaultMaxSlippageBps: 300 });
    expect(screen.queryByText(/high slippage tolerance/i)).not.toBeInTheDocument();
  });

  it('blocks confirmation when actual shares fall below the minimum', () => {
    const { confirm } = setup({ actualShares: 900, defaultMaxSlippageBps: 50 });
    expect(screen.getByRole('alert')).toHaveTextContent(/below your minimum tolerance/i);
    expect(confirm).toBeDisabled();
  });
});

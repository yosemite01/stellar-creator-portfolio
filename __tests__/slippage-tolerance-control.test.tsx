import { render, screen, fireEvent } from '@testing-library/react';
import { SlippageToleranceControl } from '@/components/payments/slippage-tolerance-control';

describe('SlippageToleranceControl', () => {
  it('accepts a valid slippage value within bounds', () => {
    const onChange = jest.fn();
    render(<SlippageToleranceControl value={1} onChange={onChange} />);

    const input = screen.getByLabelText(/slippage tolerance/i);
    fireEvent.change(input, { target: { value: '2' } });

    expect(onChange).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('rejects values above the maximum', () => {
    const onChange = jest.fn();
    render(<SlippageToleranceControl value={1} onChange={onChange} />);

    const input = screen.getByLabelText(/slippage tolerance/i);
    fireEvent.change(input, { target: { value: '50' } });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/10% or less/i);
  });

  it('rejects negative values', () => {
    const onChange = jest.fn();
    render(<SlippageToleranceControl value={1} onChange={onChange} />);

    const input = screen.getByLabelText(/slippage tolerance/i);
    fireEvent.change(input, { target: { value: '-1' } });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 0%/i);
  });

  it('shows a warning when slippage exceeds 3%', () => {
    render(<SlippageToleranceControl value={5} onChange={jest.fn()} />);

    expect(screen.getByRole('status')).toHaveTextContent(/high slippage/i);
  });

  it('does not show a warning at or below 3%', () => {
    render(<SlippageToleranceControl value={3} onChange={jest.fn()} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

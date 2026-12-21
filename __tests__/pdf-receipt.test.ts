import { describe, expect, it } from 'vitest';
import { formatReceiptDate, generatePdfReceipt, type PdfReceiptInput } from '@/lib/payouts/pdf-receipt';

const baseInput: PdfReceiptInput = {
  receiptId: 'rcpt_0001',
  issuedAt: new Date('2024-01-15T12:34:56.000Z'),
  payerName: 'Alice Payer',
  payeeName: 'Bob Payee',
  currency: 'USDC',
  lineItems: [
    { description: 'Design work', quantity: 2, unitAmount: 50, amount: 100 },
    { description: 'Review', quantity: 1, unitAmount: 25, amount: 25 },
  ],
  subtotal: 125,
  fees: 1.5,
  total: 126.5,
  txHash: '0xabc123def4567890abc123def4567890abc123def4567890abc123def4567890',
  network: 'Stellar Testnet',
  memo: 'Invoice #42',
};

describe('pdf-receipt', () => {
  it('formats dates deterministically in UTC', () => {
    expect(formatReceiptDate('2024-01-15T12:34:56.000Z')).toBe('2024-01-15 12:34:56 UTC');
    expect(formatReceiptDate(new Date('2024-01-15T12:34:56.000Z'))).toBe('2024-01-15 12:34:56 UTC');
  });

  it('throws on invalid dates', () => {
    expect(() => formatReceiptDate('not-a-date')).toThrow(/Invalid receipt date/);
  });

  it('produces deterministic output for identical input', async () => {
    const first = await generatePdfReceipt(baseInput);
    const second = await generatePdfReceipt(baseInput);
    expect(first.equals(second)).toBe(true);
  });

  it('matches the receipt snapshot', async () => {
    const pdf = await generatePdfReceipt(baseInput);
    expect(pdf.toString('base64')).toMatchSnapshot();
  });

  it('includes transaction hash and fees in the rendered text', async () => {
    const pdf = await generatePdfReceipt(baseInput);
    const text = pdf.toString('latin1');
    expect(text).toContain(baseInput.txHash);
    expect(text).toContain('Fees');
    expect(text).toContain('1.50 USDC');
  });
});

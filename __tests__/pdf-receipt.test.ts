import { describe, expect, it } from 'vitest';
import {
  generateReceiptPdf,
  signReceipt,
  verifyReceiptSignature,
} from '@/lib/payouts/pdf-receipt';
import type { PayoutReceipt } from '@/lib/payouts/types';

const receipt: PayoutReceipt = {
  receiptNumber: 'RCPT-0001',
  payoutId: 'payout_1',
  issuedAt: '2024-01-15T12:34:56.000Z',
  freelancer: { userId: 'u_free', name: 'Bob Payee', stellarAddress: 'GABC' },
  client: { userId: 'u_client', name: 'Alice Payer' },
  bounty: { id: 'b_1', title: 'Design work' },
  payoutType: 'on-chain',
  currency: 'USDC',
  feeBreakdown: {
    grossAmount: 125,
    platformFeeRate: 0.1,
    platformFeeAmount: 12.5,
    netPayoutAmount: 112.5,
    currency: 'USDC',
  },
  stellarTxHash: 'abc123def4567890abc123def4567890abc123def4567890abc123def4567890',
  status: 'completed',
  notes: '',
};

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

describe('pdf-receipt (#1964)', () => {
  it('produces identical bytes for identical input', () => {
    expect(Buffer.from(generateReceiptPdf(receipt)).equals(Buffer.from(generateReceiptPdf(receipt)))).toBe(true);
  });

  it('formats the issue date in UTC without milliseconds', () => {
    expect(text(generateReceiptPdf(receipt))).toContain('Issue Date: 2024-01-15T12:34:56Z');
  });

  it('includes the transaction hash and the fee breakdown', () => {
    const pdf = text(generateReceiptPdf(receipt));
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain(receipt.stellarTxHash);
    expect(pdf).toContain('Platform Fee Deducted: -12.50 USDC');
  });

  it('embeds a signature that verifies and rejects tampering', () => {
    const signature = signReceipt(receipt);
    expect(text(generateReceiptPdf(receipt))).toContain(signature);
    expect(verifyReceiptSignature(receipt, signature)).toBe(true);
    expect(
      verifyReceiptSignature(
        { ...receipt, feeBreakdown: { ...receipt.feeBreakdown, netPayoutAmount: 999 } },
        signature,
      ),
    ).toBe(false);
  });
});

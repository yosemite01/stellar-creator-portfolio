import {
  requireIdempotencyKey,
  withIdempotency,
  type IdempotencyStore,
} from './idempotency';

export interface PaymentRequest {
  amount: string;
  destination: string;
  asset?: string;
  memo?: string;
}

export interface PaymentResult {
  paymentId: string;
  status: 'submitted' | 'failed';
  amount: string;
  destination: string;
}

export interface PaymentFlowDeps {
  submitPayment: (request: PaymentRequest) => Promise<PaymentResult>;
  store?: IdempotencyStore;
}

/**
 * Run a payment mutation with idempotency enforced. The `Idempotency-Key`
 * header is required; duplicate requests with the same key return the stored
 * result instead of submitting a second payment.
 */
export async function runPaymentFlow(
  headers: Headers | Record<string, string | string[] | undefined>,
  request: PaymentRequest,
  deps: PaymentFlowDeps,
): Promise<{ status: number; body: PaymentResult; replayed: boolean }> {
  const key = requireIdempotencyKey(headers);

  return withIdempotency<PaymentResult>(
    key,
    async () => {
      const result = await deps.submitPayment(request);
      return {
        status: result.status === 'submitted' ? 201 : 502,
        body: result,
      };
    },
    deps.store,
  );
}

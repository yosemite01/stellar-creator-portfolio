import { describe, it, expect, beforeEach } from 'vitest'
import type Stripe from 'stripe'
import { processStripeWebhookEvent } from '@/lib/payments/stripe-webhook'
import {
  __resetEscrowStoreForTests,
  createEscrow,
  attachPaymentIntent,
  getEscrow,
  findEscrowByPaymentIntent,
} from '@/lib/payments/escrow-service'

describe('processStripeWebhookEvent', () => {
  beforeEach(() => {
    __resetEscrowStoreForTests()
  })

  it('marks escrow funded on amount_capturable_updated', async () => {
    const e = createEscrow({
      bountyId: 'b-1',
      clientUserId: 'u1',
      amountCents: 1000,
    })
    attachPaymentIntent(e.id, 'pi_abc')

    const pi = {
      id: 'pi_abc',
      object: 'payment_intent',
      status: 'requires_capture',
      metadata: { escrowId: e.id },
      latest_charge: null,
    } as unknown as Stripe.PaymentIntent

    const event = {
      id: 'evt_1',
      object: 'event',
      type: 'payment_intent.amount_capturable_updated',
      data: { object: pi },
    } as Stripe.Event

    await processStripeWebhookEvent(event)
    expect(getEscrow(e.id)?.status).toBe('funded_authorized')
  })

  it('resolves escrow by payment intent id', async () => {
    const e = createEscrow({
      bountyId: 'b-1',
      clientUserId: 'u1',
      amountCents: 1000,
    })
    attachPaymentIntent(e.id, 'pi_xyz')

    const pi = {
      id: 'pi_xyz',
      object: 'payment_intent',
      status: 'requires_capture',
      metadata: {},
      latest_charge: null,
    } as unknown as Stripe.PaymentIntent

    await processStripeWebhookEvent({
      type: 'payment_intent.amount_capturable_updated',
      data: { object: pi },
    } as Stripe.Event)

    expect(findEscrowByPaymentIntent('pi_xyz')?.status).toBe('funded_authorized')
  })
})

describe('processStripeWebhookEvent idempotency (#1907)', () => {
  beforeEach(() => {
    __resetEscrowStoreForTests()
  })

  it('applies payment_intent.succeeded once even if delivered twice', async () => {
    const e = createEscrow({ bountyId: 'b-dup', clientUserId: 'u1', amountCents: 1000 })
    attachPaymentIntent(e.id, 'pi_dup')
    const event = {
      id: 'evt_dup',
      object: 'event',
      type: 'payment_intent.succeeded',
      data: {
        object: { id: 'pi_dup', object: 'payment_intent', metadata: { escrowId: e.id }, latest_charge: null },
      },
    } as unknown as Stripe.Event

    const first = await processStripeWebhookEvent(event)
    expect(first?.status).toBe('released')
    const releasedAt = getEscrow(e.id)?.updatedAt

    const second = await processStripeWebhookEvent(event)
    expect(second).toBeNull()
    expect(getEscrow(e.id)?.updatedAt).toBe(releasedAt)
  })
})

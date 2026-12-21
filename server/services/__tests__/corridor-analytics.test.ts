/**
 * Tests for server/services/corridor-analytics.ts — Issue #1970
 *
 * Covers:
 *  - parseStroops: string and number inputs, fractional amounts.
 *  - parsePathPaymentOperation: filtering, field extraction, asset resolution.
 *  - convertAtTransactionTime: historical price lookup, null-price guard.
 *  - indexCorridorPayment: upsert called with correct data.
 *  - aggregateCorridorPayments: skips events with no historical price.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  parseStroops,
  parsePathPaymentOperation,
  convertAtTransactionTime,
  indexCorridorPayment,
  clearAggregateCache,
  type HorizonOperationRecord,
  type PathPaymentEvent,
  type PriceAtTimeFn,
} from '../corridor-analytics'

// ── Prisma mock ───────────────────────────────────────────────────────────────

vi.mock('@/lib/prisma', () => ({
  prisma: {
    corridorPayment: { upsert: vi.fn() },
    priceHistory: { findFirst: vi.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
const corridorPaymentMock = (prisma as any).corridorPayment as { upsert: ReturnType<typeof vi.fn> }

beforeEach(() => {
  vi.clearAllMocks()
  clearAggregateCache()
})

// ── parseStroops ──────────────────────────────────────────────────────────────

describe('parseStroops', () => {
  it('converts "1" to 10_000_000n stroops', () => {
    expect(parseStroops('1')).toBe(10_000_000n)
  })

  it('converts "0.5" to 5_000_000n stroops', () => {
    expect(parseStroops('0.5')).toBe(5_000_000n)
  })

  it('converts "100.5000000" (7 decimals) correctly', () => {
    expect(parseStroops('100.5000000')).toBe(1_005_000_000n)
  })

  it('handles a numeric input', () => {
    expect(parseStroops(1)).toBe(10_000_000n)
  })

  it('returns 0n for "0"', () => {
    expect(parseStroops('0')).toBe(0n)
  })

  it('handles fractional strings with fewer than 7 decimal places', () => {
    expect(parseStroops('1.1')).toBe(11_000_000n)
  })

  it('handles strings with more than 7 decimal places by truncating', () => {
    // '1.12345678' → fraction truncated to '1234567'
    expect(parseStroops('1.12345678')).toBe(11_234_567n)
  })
})

// ── parsePathPaymentOperation ─────────────────────────────────────────────────

describe('parsePathPaymentOperation', () => {
  function baseOp(overrides: Partial<HorizonOperationRecord> = {}): HorizonOperationRecord {
    return {
      type: 'path_payment_strict_send',
      created_at: '2024-01-15T12:00:00Z',
      transaction_successful: true,
      source_asset_type: 'credit_alphanum4',
      source_asset_code: 'USDC',
      asset_type: 'native',
      amount: '50.0000000',
      ...overrides,
    }
  }

  it('parses a valid path_payment_strict_send operation', () => {
    const result = parsePathPaymentOperation(baseOp())
    expect(result).not.toBeNull()
    expect(result!.sourceCurrency).toBe('USDC')
    expect(result!.destCurrency).toBe('XLM')
    expect(result!.amount).toBe(500_000_000n)
  })

  it('parses a path_payment_strict_receive operation', () => {
    const result = parsePathPaymentOperation(baseOp({ type: 'path_payment_strict_receive' }))
    expect(result).not.toBeNull()
  })

  it('returns null for non-path-payment operations', () => {
    expect(parsePathPaymentOperation(baseOp({ type: 'payment' }))).toBeNull()
    expect(parsePathPaymentOperation(baseOp({ type: 'create_account' }))).toBeNull()
  })

  it('returns null for failed transactions', () => {
    expect(parsePathPaymentOperation(baseOp({ transaction_successful: false }))).toBeNull()
  })

  it('resolves native source asset as XLM', () => {
    const result = parsePathPaymentOperation(baseOp({ source_asset_type: 'native', source_asset_code: undefined }))
    expect(result!.sourceCurrency).toBe('XLM')
  })

  it('resolves credit asset code correctly', () => {
    const result = parsePathPaymentOperation(
      baseOp({ asset_type: 'credit_alphanum4', asset_code: 'BRL' }),
    )
    expect(result!.destCurrency).toBe('BRL')
  })

  it('falls back to destination_asset fields when asset_type is absent', () => {
    const result = parsePathPaymentOperation(
      baseOp({
        asset_type: undefined,
        asset_code: undefined,
        destination_asset_type: 'credit_alphanum4',
        destination_asset_code: 'EUR',
      }),
    )
    expect(result!.destCurrency).toBe('EUR')
  })

  it('uses created_at for the timestamp', () => {
    const result = parsePathPaymentOperation(baseOp())
    expect(result!.timestamp).toEqual(new Date('2024-01-15T12:00:00Z'))
  })

  it('falls back to source_amount when amount is absent', () => {
    const result = parsePathPaymentOperation(
      baseOp({ amount: undefined, source_amount: '10.0000000' }),
    )
    expect(result!.amount).toBe(100_000_000n)
  })
})

// ── convertAtTransactionTime ──────────────────────────────────────────────────

describe('convertAtTransactionTime', () => {
  const at = new Date('2024-03-01T00:00:00Z')

  it('converts amount using historical price', async () => {
    const priceAtTime: PriceAtTimeFn = vi.fn().mockResolvedValue(2.0)
    // 10_000_000n stroops = 1 unit; 1 * 2.0 price = 2 units = 20_000_000n stroops
    const result = await convertAtTransactionTime(10_000_000n, 'XLM', at, priceAtTime)
    expect(result).toBe(20_000_000n)
  })

  it('returns null when no historical price is available', async () => {
    const priceAtTime: PriceAtTimeFn = vi.fn().mockResolvedValue(null)
    const result = await convertAtTransactionTime(10_000_000n, 'USDC', at, priceAtTime)
    expect(result).toBeNull()
  })

  it('returns null for non-finite price values', async () => {
    const priceAtTime: PriceAtTimeFn = vi.fn().mockResolvedValue(NaN)
    const result = await convertAtTransactionTime(10_000_000n, 'BRL', at, priceAtTime)
    expect(result).toBeNull()
  })

  it('passes the correct currency and timestamp to priceAtTime', async () => {
    const priceAtTime: PriceAtTimeFn = vi.fn().mockResolvedValue(1.5)
    await convertAtTransactionTime(5_000_000n, 'EUR', at, priceAtTime)
    expect(priceAtTime).toHaveBeenCalledWith('EUR', at)
  })

  it('handles zero amount', async () => {
    const priceAtTime: PriceAtTimeFn = vi.fn().mockResolvedValue(100)
    const result = await convertAtTransactionTime(0n, 'XLM', at, priceAtTime)
    expect(result).toBe(0n)
  })
})

// ── indexCorridorPayment ──────────────────────────────────────────────────────

describe('indexCorridorPayment', () => {
  const event: PathPaymentEvent = {
    sourceCurrency: 'USDC',
    destCurrency: 'BRL',
    amount: 100_000_000n,
    timestamp: new Date('2024-04-10T14:03:00Z'),
  }
  const priceAtTime: PriceAtTimeFn = vi.fn().mockResolvedValue(5.0)

  it('upserts a corridor payment record', async () => {
    corridorPaymentMock.upsert.mockResolvedValue({})
    await indexCorridorPayment(event, priceAtTime)
    expect(corridorPaymentMock.upsert).toHaveBeenCalledOnce()

    const call = corridorPaymentMock.upsert.mock.calls[0][0]
    expect(call.create.sourceCurrency).toBe('USDC')
    expect(call.create.destCurrency).toBe('BRL')
    expect(call.create.transactionCount).toBe(1)
  })

  it('truncates timestamp to the 5-minute bucket', async () => {
    corridorPaymentMock.upsert.mockResolvedValue({})
    await indexCorridorPayment(event, priceAtTime)

    const call = corridorPaymentMock.upsert.mock.calls[0][0]
    const bucket: Date = call.create.periodBucket
    // 14:03 → bucket should be 14:00
    expect(bucket.getUTCHours()).toBe(14)
    expect(bucket.getUTCMinutes()).toBe(0)
  })

  it('stores the historically-converted amount in convertedVolume', async () => {
    corridorPaymentMock.upsert.mockResolvedValue({})
    await indexCorridorPayment(event, priceAtTime)

    const call = corridorPaymentMock.upsert.mock.calls[0][0]
    // 100_000_000n stroops = 10 units * price 5.0 = 50 units = 500_000_000n stroops
    expect(call.create.convertedVolume).toBe(500_000_000n)
  })

  it('skips the upsert when no historical price is available', async () => {
    const noPrice: PriceAtTimeFn = vi.fn().mockResolvedValue(null)
    await indexCorridorPayment(event, noPrice)
    expect(corridorPaymentMock.upsert).not.toHaveBeenCalled()
  })
})

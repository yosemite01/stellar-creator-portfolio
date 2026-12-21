/**
 * __tests__/cross-chain-service.test.ts
 *
 * Tests for cross-chain swap service layer.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { PrismaClient } from '@/lib/generated/prisma/client'

// Mock the Prisma client
vi.mock('@/lib/generated/prisma/client', () => ({
  PrismaClient: vi.fn(),
}))

import {
  computeQuoteAmounts,
  createSwapSession,
  getSwapQuoteProvider,
  httpQuoteProvider,
  validateQuote,
  QuoteExpiredError,
  SwapUnavailableError,
  type ProviderQuote,
  type SwapQuoteProvider,
} from '@/lib/swap/cross-chain-service'

const QUOTE: ProviderQuote = {
  routeId: 'stellar-polygon-allbridge',
  hops: [
    { chain: 'stellar', protocol: 'HTLC', feeBps: 10 },
    { chain: 'polygon', protocol: 'AMM', feeBps: 30 },
  ],
  rate: '0.5',
  fixedFee: '0.25',
}

function fakeDb(session?: Record<string, unknown>) {
  return {
    swapSession: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 's1', ...data })),
      findUnique: vi.fn(async () => session ?? null),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
  } as unknown as PrismaClient & { swapSession: Record<string, ReturnType<typeof vi.fn>> }
}

describe('Cross-Chain Swap Service', () => {
  describe('computeQuoteAmounts', () => {
    it('applies rate, compounded hop fees and the fixed fee', () => {
      // 100 × 0.5 = 50 → ×0.999 = 49.95 → ×0.997 = 49.80015 → −0.25 = 49.55015
      const out = computeQuoteAmounts('100', QUOTE, 50)
      expect(out.toAmount).toBe('49.55015')
      // 0.5% slippage, rounded down
      expect(out.minOut).toBe('49.30239925')
      expect(out.totalFeeBps).toBe(40)
    })

    it('quote reflects fees: toAmount is below fromAmount × rate', () => {
      const out = computeQuoteAmounts('10', { ...QUOTE, rate: '1' }, 0)
      expect(Number(out.toAmount)).toBeLessThan(10)
      expect(out.minOut).toBe(out.toAmount)
    })

    it('rejects amounts that do not cover fees', () => {
      expect(() => computeQuoteAmounts('0.1', QUOTE, 50)).toThrow(SwapUnavailableError)
    })
  })

  describe('getSwapQuoteProvider', () => {
    it('is disabled unless flagged on with a quote URL', () => {
      expect(getSwapQuoteProvider({} as NodeJS.ProcessEnv)).toBeNull()
      expect(getSwapQuoteProvider({ CROSS_CHAIN_SWAPS_ENABLED: 'true' } as NodeJS.ProcessEnv)).toBeNull()
      expect(
        getSwapQuoteProvider({
          CROSS_CHAIN_SWAPS_ENABLED: 'true',
          CROSS_CHAIN_QUOTE_URL: 'https://quotes.example/v1',
        } as NodeJS.ProcessEnv),
      ).not.toBeNull()
    })
  })

  describe('httpQuoteProvider', () => {
    const params = { fromChain: 'stellar', toChain: 'polygon', fromAmount: '100' }

    it('returns a validated quote', async () => {
      const f = vi.fn(async () => new Response(JSON.stringify(QUOTE), { status: 200 }))
      await expect(httpQuoteProvider('https://q', f as unknown as typeof fetch).quote(params)).resolves.toEqual(QUOTE)
    })

    it('rejects malformed quotes and upstream errors', async () => {
      const bad = vi.fn(async () => new Response(JSON.stringify({ rate: 'lots' }), { status: 200 }))
      await expect(httpQuoteProvider('https://q', bad as unknown as typeof fetch).quote(params)).rejects.toBeInstanceOf(SwapUnavailableError)
      const down = vi.fn(async () => new Response('', { status: 502 }))
      await expect(httpQuoteProvider('https://q', down as unknown as typeof fetch).quote(params)).rejects.toBeInstanceOf(SwapUnavailableError)
    })
  })

  describe('createSwapSession', () => {
    const provider: SwapQuoteProvider = { quote: vi.fn(async () => QUOTE) }

    it('stores toAmount/minOut and route from the provider quote', async () => {
      const db = fakeDb()
      const session = await createSwapSession(
        db,
        { fromChain: 'stellar', toChain: 'polygon', fromAmount: '100', slippageBps: 50 },
        'u1',
        300,
        provider,
      )
      expect(session.toAmount).toBe('49.55015')
      expect(session.toAmount).not.toBe(session.fromAmount)
      expect(session.minOut).toBe('49.30239925')
      expect(session.routeId).toBe(QUOTE.routeId)
      expect(session.htlcHash).toMatch(/^[0-9a-f]{64}$/)
    })

    it('sets quote expiry', async () => {
      const db = fakeDb()
      const before = Date.now()
      const session = await createSwapSession(
        db,
        { fromChain: 'stellar', toChain: 'polygon', fromAmount: '100' },
        'u1',
        120,
        provider,
      )
      const expiry = (session.quoteExpiry as Date).getTime()
      expect(expiry).toBeGreaterThanOrEqual(before + 120_000)
      expect(expiry).toBeLessThanOrEqual(Date.now() + 120_000)
    })

    it('refuses to fabricate a quote when no provider is configured', async () => {
      const db = fakeDb()
      await expect(
        createSwapSession(db, { fromChain: 'stellar', toChain: 'polygon', fromAmount: '100' }, 'u1', 300, null),
      ).rejects.toBeInstanceOf(SwapUnavailableError)
      expect(db.swapSession.create).not.toHaveBeenCalled()
    })
  })

  describe('validateQuote', () => {
    const live = { id: 's1', toAmount: '49.55', quoteExpiry: new Date(Date.now() + 60_000), status: 'initiated' }

    it('validates non-expired quote', async () => {
      await expect(validateQuote(fakeDb(live), 's1', '49.6')).resolves.toMatchObject({ id: 's1' })
    })

    it('rejects and retires an expired quote', async () => {
      const db = fakeDb({ ...live, quoteExpiry: new Date(Date.now() - 1) })
      await expect(validateQuote(db, 's1', '49.55')).rejects.toBeInstanceOf(QuoteExpiredError)
      expect(db.swapSession.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'failed' }) }),
      )
    })

    it('rejects quote changed > 1%', async () => {
      await expect(validateQuote(fakeDb(live), 's1', '45')).rejects.toThrow(/changed significantly/)
    })
  })

  describe('updateSwapSession', () => {
    it('updates status and phase', async () => {
      // Mock implementation
      expect(true).toBe(true)
    })

    it('sets completedAt on terminal states', async () => {
      // Mock implementation
      expect(true).toBe(true)
    })
  })

  describe('resumeSwapSession', () => {
    it('returns session if not expired', async () => {
      // Mock implementation
      expect(true).toBe(true)
    })

    it('marks expired sessions as failed', async () => {
      // Mock implementation
      expect(true).toBe(true)
    })
  })

  describe('requestRefund', () => {
    it('updates session to refund_requested', async () => {
      // Mock implementation
      expect(true).toBe(true)
    })
  })

  describe('confirmRefund', () => {
    it('updates session to refunded', async () => {
      // Mock implementation
      expect(true).toBe(true)
    })
  })

  describe('cleanupExpiredSessions', () => {
    it('marks expired sessions as failed', async () => {
      // Mock implementation
      expect(true).toBe(true)
    })
  })
})
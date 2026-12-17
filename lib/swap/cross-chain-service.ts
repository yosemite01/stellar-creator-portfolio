/**
 * lib/swap/cross-chain-service.ts
 *
 * Service layer for cross-chain swaps with:
 * - Quotes with expiry and min-out
 * - State machine for multi-leg swaps
 * - Crash recovery (persist/resume)
 * - Refund handling
 *
 * @see https://github.com/yosemite01/stellar-creator-portfolio/issues/1725
 */

import { z } from 'zod'
import { type PrismaClient, type SwapPhase, type SwapSession, type SwapStatus } from '@/lib/generated/prisma/client'

// Re-export types for convenience
export type {
  SwapSession,
  SwapStatus,
  SwapPhase,
} from '@/lib/generated/prisma/client'

/**
 * Quote parameters for a cross-chain swap.
 */
export interface SwapQuoteParams {
  fromChain: string
  toChain: string
  fromAmount: string
  slippageBps?: number
}

// ─── Quotes (#1917) ───────────────────────────────────────────────────────────

export interface SwapHop {
  chain: string
  protocol: string
  /** Proportional fee charged by this hop, in basis points. */
  feeBps: number
}

/**
 * A route and price from a real quote source. `rate` is destination units
 * received per source unit *before* hop fees; `fixedFee` is a flat fee in
 * destination units (bridge/relayer gas) deducted after hop fees.
 */
export interface ProviderQuote {
  routeId: string
  hops: SwapHop[]
  rate: string
  fixedFee: string
}

export interface SwapQuoteProvider {
  quote(params: SwapQuoteParams): Promise<ProviderQuote>
}

/** Cross-chain swaps are disabled or no quote source is configured. */
export class SwapUnavailableError extends Error {
  constructor(message = 'Cross-chain swaps are currently unavailable.') {
    super(message)
    this.name = 'SwapUnavailableError'
  }
}

/** The quote's server-side expiry has passed; it can no longer be executed. */
export class QuoteExpiredError extends Error {
  constructor() {
    super('Quote has expired. Please request a new quote.')
    this.name = 'QuoteExpiredError'
  }
}

const ProviderQuoteSchema = z.object({
  routeId: z.string().min(1),
  hops: z
    .array(
      z.object({
        chain: z.string().min(1),
        protocol: z.string().min(1),
        feeBps: z.number().int().min(0).max(10_000),
      }),
    )
    .min(1),
  rate: z.string().regex(/^\d+(\.\d+)?$/),
  fixedFee: z.string().regex(/^\d+(\.\d+)?$/),
})

/**
 * Quote source backed by an HTTP endpoint (`CROSS_CHAIN_QUOTE_URL`) that
 * accepts the quote params as JSON and returns a `ProviderQuote`.
 */
export function httpQuoteProvider(url: string, fetchImpl: typeof fetch = fetch): SwapQuoteProvider {
  return {
    async quote(params) {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) throw new SwapUnavailableError(`Quote source responded ${res.status}`)
      const parsed = ProviderQuoteSchema.safeParse(await res.json())
      if (!parsed.success) throw new SwapUnavailableError('Quote source returned an invalid quote')
      return parsed.data
    },
  }
}

/**
 * The configured quote source, or `null` when cross-chain swaps are off.
 * Swaps are enabled only with `CROSS_CHAIN_SWAPS_ENABLED=true` *and* a
 * `CROSS_CHAIN_QUOTE_URL`; there is no built-in fallback price.
 */
export function getSwapQuoteProvider(env: NodeJS.ProcessEnv = process.env): SwapQuoteProvider | null {
  if (env.CROSS_CHAIN_SWAPS_ENABLED !== 'true') return null
  const url = env.CROSS_CHAIN_QUOTE_URL
  return url ? httpQuoteProvider(url) : null
}

// Fixed-point helpers: amounts are decimal strings; math runs on bigint at
// 1e-8 precision so fees and slippage never pick up float error.
const DECIMALS = 8
const SCALE = BigInt(10) ** BigInt(DECIMALS)
const BPS = BigInt(10_000)

function toUnits(value: string): bigint {
  if (!/^\d+(\.\d+)?$/.test(value)) throw new Error(`Invalid decimal amount: ${value}`)
  const [whole, frac = ''] = value.split('.')
  return BigInt(whole) * SCALE + BigInt(frac.slice(0, DECIMALS).padEnd(DECIMALS, '0'))
}

function fromUnits(units: bigint): string {
  const negative = units < BigInt(0)
  const abs = negative ? -units : units
  const frac = (abs % SCALE).toString().padStart(DECIMALS, '0').replace(/0+$/, '')
  return `${negative ? '-' : ''}${abs / SCALE}${frac ? `.${frac}` : ''}`
}

/**
 * Destination amount and minimum output for `fromAmount` under a provider
 * quote: gross = fromAmount × rate, minus each hop's fee (compounded), minus
 * the fixed fee; `minOut` applies the user's slippage tolerance to that.
 * Results round down so the user is never promised more than the route pays.
 */
export function computeQuoteAmounts(
  fromAmount: string,
  quote: Pick<ProviderQuote, 'rate' | 'hops' | 'fixedFee'>,
  slippageBps: number,
): { toAmount: string; minOut: string; totalFeeBps: number } {
  let out = (toUnits(fromAmount) * toUnits(quote.rate)) / SCALE
  for (const hop of quote.hops) {
    out = (out * (BPS - BigInt(hop.feeBps))) / BPS
  }
  out -= toUnits(quote.fixedFee)
  if (out <= BigInt(0)) {
    throw new SwapUnavailableError('Amount is too small to cover swap fees.')
  }
  const minOut = (out * (BPS - BigInt(slippageBps))) / BPS
  const totalFeeBps = quote.hops.reduce((s, h) => s + h.feeBps, 0)
  return { toAmount: fromUnits(out), minOut: fromUnits(minOut), totalFeeBps }
}

/**
 * Create a new swap session with a quote.
 *
 * Fetches a real quote from `provider`, derives `toAmount`/`minOut` from it
 * and sets the server-side quote expiry.
 *
 * @param prisma - Prisma client instance
 * @param params - Quote parameters
 * @param userId - User ID
 * @param ttlSeconds - Quote expiry in seconds (default: 300)
 * @param provider - Quote source (default: the configured one)
 * @returns Created swap session
 * @throws SwapUnavailableError when swaps are disabled or no quote can be had
 */
export async function createSwapSession(
  prisma: PrismaClient,
  params: SwapQuoteParams,
  userId: string,
  ttlSeconds = 300, // 5 minutes default
  provider: SwapQuoteProvider | null = getSwapQuoteProvider(),
): Promise<SwapSession> {
  if (!provider) throw new SwapUnavailableError()
  const { fromChain, toChain, fromAmount, slippageBps = 50 } = params

  const quote = await provider.quote({ fromChain, toChain, fromAmount, slippageBps })
  const { toAmount, minOut } = computeQuoteAmounts(fromAmount, quote, slippageBps)

  // Generate HTLC preimage and hash
  const secret = crypto.randomUUID()
  const hash = await sha256(secret)

  // Calculate expiry timestamp
  const quoteExpiry = new Date(Date.now() + ttlSeconds * 1000)

  const session = await prisma.swapSession.create({
    data: {
      userId,
      fromChain,
      toChain,
      fromAmount,
      toAmount,
      minOut,
      quoteExpiry,
      routeId: quote.routeId,
      hops: quote.hops.map((h) => ({ chain: h.chain, protocol: h.protocol, feeBps: h.feeBps })),
      htlcHash: hash,
      status: 'initiated',
      phase: 'initiated',
      htlcLocktime: Math.floor(ttlSeconds / 5), // Locktime is 1/5 of expiry
    },
    // The row includes htlcSecret; API routes must strip it before responding.
  })

  return session
}

/**
 * Mark an expired, not-yet-started session as failed so it can never be
 * executed later, then throw `QuoteExpiredError`.
 */
export async function expireQuote(prisma: PrismaClient, sessionId: string): Promise<never> {
  await prisma.swapSession.updateMany({
    where: { id: sessionId, status: { in: ['initiated'] } },
    data: { status: 'failed', phase: 'error', completedAt: new Date() },
  })
  throw new QuoteExpiredError()
}

/**
 * Validate a quote before execution.
 *
 * Checks expiry and ensures the quote hasn't changed significantly.
 *
 * @param prisma - Prisma client instance
 * @param sessionId - Swap session ID
 * @param currentToAmount - Current quoted amount
 * @returns Validated session
 */
export async function validateQuote(
  prisma: PrismaClient,
  sessionId: string,
  currentToAmount: string,
): Promise<SwapSession> {
  const session = await prisma.swapSession.findUnique({
    where: { id: sessionId },
  })

  if (!session) {
    throw new Error(`Swap session ${sessionId} not found`)
  }

  // Check expiry (server clock is authoritative)
  if (new Date() > session.quoteExpiry) {
    await expireQuote(prisma, sessionId)
  }

  // Check if quote changed significantly (> 1% difference)
  const currentAmountNum = parseFloat(currentToAmount)
  const originalAmountNum = parseFloat(session.toAmount)
  const diffPct = Math.abs(currentAmountNum - originalAmountNum) / originalAmountNum

  if (diffPct > 0.01) {
    throw new Error('Quote has changed significantly. Please review the new quote.')
  }

  return session
}

/**
 * Update session status and phase.
 *
 * @param prisma - Prisma client instance
 * @param sessionId - Session ID
 * @param status - New status
 * @param phase - New phase
 * @param metadata - Optional metadata
 * @returns Updated session
 */
export async function updateSwapSession(
  prisma: PrismaClient,
  sessionId: string,
  status: SwapStatus,
  phase?: SwapPhase,
  metadata?: { htlcSecret?: string; refundTxId?: string },
): Promise<SwapSession> {
  const update: any = {
    status,
    phase,
    completedAt: status === 'completed' || status === 'refunded' || status === 'failed' ? new Date() : undefined,
  }

  if (metadata?.htlcSecret) {
    update.htlcSecret = metadata.htlcSecret
  }
  if (metadata?.refundTxId) {
    update.refundTxId = metadata.refundTxId
  }
  if (status === 'refunded') {
    update.refundedAt = new Date()
  }

  return prisma.swapSession.update({
    where: { id: sessionId },
    data: update,
  })
}

/**
 * Resume a swap session by ID.
 *
 * Returns the session if not expired, allows resuming from current state.
 *
 * @param prisma - Prisma client instance
 * @param sessionId - Session ID
 * @returns Session if valid for resume
 */
export async function resumeSwapSession(
  prisma: PrismaClient,
  sessionId: string,
): Promise<SwapSession | null> {
  const session = await prisma.swapSession.findUnique({
    where: { id: sessionId },
  })

  if (!session) {
    return null
  }

  // Check expiry
  if (new Date() > session.quoteExpiry) {
    // Mark as expired
    await prisma.swapSession.update({
      where: { id: sessionId },
      data: {
        status: 'failed',
        phase: 'error',
        completedAt: new Date(),
      },
    })
    return null
  }

  return session
}

/**
 * Request a refund for a failed swap.
 *
 * @param prisma - Prisma client instance
 * @param sessionId - Session ID
 * @param refundTxId - Transaction ID of the refund
 * @returns Updated session
 */
export async function requestRefund(
  prisma: PrismaClient,
  sessionId: string,
  refundTxId: string,
): Promise<SwapSession> {
  return prisma.swapSession.update({
    where: { id: sessionId },
    data: {
      status: 'refund_requested',
      phase: 'refund_requested',
      refundTxId,
    },
  })
}

/**
 * Mark a session as refunded.
 *
 * @param prisma - Prisma client instance
 * @param sessionId - Session ID
 * @returns Updated session
 */
export async function confirmRefund(
  prisma: PrismaClient,
  sessionId: string,
): Promise<SwapSession> {
  return prisma.swapSession.update({
    where: { id: sessionId },
    data: {
      status: 'refunded',
      phase: 'refunded',
      refundedAt: new Date(),
    },
  })
}

/**
 * Cleanup expired swap sessions.
 *
 * Marks sessions as failed if quote has expired and swap hasn't started.
 *
 * @param prisma - Prisma client instance
 * @returns Count of cleaned up sessions
 */
export async function cleanupExpiredSessions(
  prisma: PrismaClient,
): Promise<number> {
  const result = await prisma.swapSession.updateMany({
    where: {
      AND: [
        { quoteExpiry: { lt: new Date() } },
        { status: { in: ['initiated', 'source_lock'] } },
      ],
    },
    data: {
      status: 'failed',
      phase: 'error',
      completedAt: new Date(),
    },
  })

  return result.count
}

/**
 * Calculate SHA-256 hash of a string.
 *
 * @param input - Input string
 * @returns Hex string of the hash
 */
async function sha256(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder()
    const data = encoder.encode(input)
    const hashBuffer = await crypto.subtle.digest('SHA-256', data)
    const hashArray = Array.from(new Uint8Array(hashBuffer))
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
  }
  
  // Fallback for Node.js
  const { createHash } = await import('crypto')
  return createHash('sha256').update(input).digest('hex')
}

/**
 * Get all swap sessions for a user.
 *
 * @param prisma - Prisma client instance
 * @param userId - User ID
 * @param limit - Max results
 * @param offset - Pagination offset
 * @returns List of sessions
 */
export async function listUserSwapSessions(
  prisma: PrismaClient,
  userId: string,
  limit = 20,
  offset = 0,
): Promise<SwapSession[]> {
  return prisma.swapSession.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    skip: offset,
  })
}
/**
 * Fee calculation logic — Issue #344, #1724
 *
 * Platform fee: configured on-chain via core contract (fee_bps) and escrow
 * contract (fee_cap), currently 2.5% with 500 USDC cap.
 *
 * All fee calculations use **integer truncation** (floor division) to match
 * the Rust contract behavior exactly:
 *   fee = (amount * fee_bps) / 10_000
 *
 * This matches:
 * - `compute_fee` in `backend/contracts/core/src/fee.rs`
 * - `platform_fee` in `backend/contracts/escrow/src/lib.rs`
 *
 * Shared test vectors are in `fixtures/fee-vectors.json` and run in both
 * TypeScript and Rust.
 */

/** Hard ceiling for governance-settable platform fees: 10% (1000 bps) — mirrors backend/contracts/core/src/fee.rs */
export const MAX_FEE_BPS = 1_000;

/** Default platform fee rate (2.5 %). Mirrors DEFAULT_PLATFORM_FEE_BPS in escrow contract. */
export const PLATFORM_FEE_BPS = 250;

/** Default maximum platform fee in token units (e.g. stroops for XLM). Mirrors DEFAULT_PLATFORM_FEE_CAP in escrow contract. */
export const PLATFORM_FEE_CAP = 500;

/**
 * Fee configuration read from the escrow contract.
 */
export interface FeeConfig {
  /** Platform fee in basis points (0-1000). */
  feeBps: number;
  /** Maximum platform fee in token units (stroops). */
  feeCap: number | bigint;
}

/**
 * Validates fee basis points against protocol bounds.
 * Mirrors `assert_valid_fee_bps` in `backend/contracts/core/src/fee.rs`.
 */
export function assertValidFeeBps(feeBps: number): void {
  if (
    !Number.isFinite(feeBps) ||
    !Number.isInteger(feeBps) ||
    feeBps < 0 ||
    feeBps > MAX_FEE_BPS
  ) {
    throw new Error(`Fee must be an integer between 0 and ${MAX_FEE_BPS} basis points (10%)`);
  }
}

/**
 * Convert an amount to integer stroops as a bigint. `bigint` input is used
 * as-is so values above 2^53 stay exact; `number` input is truncated.
 */
function toStroops(amount: number | bigint): bigint {
  return typeof amount === 'bigint' ? amount : BigInt(Math.trunc(amount));
}

/**
 * Compute platform fee in integer token units (stroops).
 *
 * Mirrors `compute_fee(amount: i128, fee_bps: u32) -> i128` in
 * `backend/contracts/core/src/fee.rs`.
 *
 * Uses **integer truncation** (floor division) which matches Rust's i128
 * division behavior: `(amount * fee_bps) / 10_000`. Exact for any bigint
 * amount; returns bigint so no precision is lost above 2^53.
 */
export function computeFee(amount: number | bigint, feeBps: number = PLATFORM_FEE_BPS): bigint {
  assertValidFeeBps(feeBps);
  // Integer truncation matches Rust: (amount * fee_bps) / 10_000
  return (toStroops(amount) * BigInt(feeBps)) / 10_000n;
}

/**
 * Compute net amount after platform fee in integer token units (stroops).
 *
 * Mirrors `compute_net(amount: i128, fee_bps: u32) -> i128` in
 * `backend/contracts/core/src/fee.rs`.
 */
export function computeNet(amount: number | bigint, feeBps: number = PLATFORM_FEE_BPS): bigint {
  const amountBig = toStroops(amount);
  return amountBig - computeFee(amountBig, feeBps);
}

/**
 * Compute platform fee with cap, matching escrow contract behavior.
 *
 * Mirrors `platform_fee` in `backend/contracts/escrow/src/lib.rs`:
 *   let raw = amount * fee_bps / 10_000;
 *   if raw > fee_cap { fee_cap } else { raw }
 */
export function computePlatformFeeWithCap(
  amount: number | bigint,
  feeBps: number,
  feeCap: number | bigint,
): bigint {
  assertValidFeeBps(feeBps);
  const rawFee = computeFee(amount, feeBps);
  const capBig = toStroops(feeCap);
  return rawFee > capBig ? capBig : rawFee;
}

/** Stellar base network fee per operation in XLM. */
export const NETWORK_FEE_XLM = 0.00001;

export interface FeeBreakdown {
  /** Gross amount the payer deposits into escrow. */
  grossAmount: number;
  /** Platform fee deducted from the gross amount. */
  platformFee: number;
  /** Net amount the payee receives after the platform fee. */
  netAmount: number;
  /** Stellar network fee paid separately in XLM. */
  networkFeeXlm: number;
  /** Effective fee rate as a percentage string, e.g. "2.50%". */
  effectiveRate: string;
}

/**
 * Calculate the full fee breakdown for an escrow deposit.
 *
 * Uses **integer truncation** to match the Rust contract exactly:
 *   fee = floor((grossAmount * feeBps) / 10_000)
 *
 * Fee math runs on exact integer stroops (bigint); the result is converted to
 * `number` only for display, so pass a bigint for amounts above 2^53.
 *
 * @param grossAmount - The total amount being deposited (in stroops).
 * @param feeConfig - Optional fee configuration (defaults to 2.5% with 500 cap).
 * @param operationCount - Number of Stellar operations in the transaction (default 1).
 */
export function calculateFees(
  grossAmount: number | bigint,
  feeConfig: FeeConfig = { feeBps: PLATFORM_FEE_BPS, feeCap: PLATFORM_FEE_CAP },
  operationCount = 1,
): FeeBreakdown {
  if (grossAmount <= 0) {
    return {
      grossAmount: 0,
      platformFee: 0,
      netAmount: 0,
      networkFeeXlm: NETWORK_FEE_XLM * operationCount,
      effectiveRate: '0.00%',
    };
  }

  const grossBig = toStroops(grossAmount);
  // Matches Rust contract: min(compute_fee(amount, fee_bps), fee_cap)
  const platformFeeBig = computePlatformFeeWithCap(grossBig, feeConfig.feeBps, feeConfig.feeCap);
  const netBig = grossBig - platformFeeBig;
  const networkFeeXlm = NETWORK_FEE_XLM * operationCount;
  const effectiveRate = ((Number(platformFeeBig) / Number(grossBig)) * 100).toFixed(2) + '%';

  // Display units only: convert from exact bigint stroops at the edge.
  return {
    grossAmount: Number(grossBig),
    platformFee: Number(platformFeeBig),
    netAmount: Number(netBig),
    networkFeeXlm,
    effectiveRate,
  };
}

/**
 * Format a FeeBreakdown into a human-readable summary string.
 * Useful for tooltips and confirmation dialogs.
 */
export function formatFeeBreakdown(breakdown: FeeBreakdown, currency = 'USDC'): string {
  return (
    `Gross: ${breakdown.grossAmount} ${currency} | ` +
    `Platform fee (${breakdown.effectiveRate}): ${breakdown.platformFee.toFixed(2)} ${currency} | ` +
    `Net to payee: ${breakdown.netAmount.toFixed(2)} ${currency} | ` +
    `Network fee: ${breakdown.networkFeeXlm} XLM`
  );
}

// ── Issue #1724: user-side fee caps ──────────────────────────────────────────

/**
 * Default tolerance (in bps of the quoted fee) a user accepts between quote
 * and execution. 0 means "never pay more than quoted".
 */
export const DEFAULT_MAX_FEE_TOLERANCE_BPS = 0;

/**
 * Compute the `max_fee` to embed in an escrow deposit from the fee quoted to
 * the user (e.g. `estimate_fund_escrow_fee`). The escrow contract's
 * `deposit_with_max_fee` reverts with `FeeExceedsMax` (#26) if the fee
 * effective at execution is higher, so a fee raised after the quote can never
 * over-charge the user.
 */
export function computeMaxFee(
  quotedFee: bigint,
  toleranceBps: number = DEFAULT_MAX_FEE_TOLERANCE_BPS,
): bigint {
  if (quotedFee < 0n) throw new Error('Quoted fee must be non-negative');
  if (!Number.isInteger(toleranceBps) || toleranceBps < 0 || toleranceBps > 10_000) {
    throw new Error('Tolerance must be an integer between 0 and 10000 bps');
  }
  // Round the tolerance up so a non-zero tolerance never truncates to 0.
  const extra = (quotedFee * BigInt(toleranceBps) + 9_999n) / 10_000n;
  return quotedFee + extra;
}

export interface DepositWithMaxFeeArgs<C> {
  bounty_id: bigint;
  payer: string;
  payee: string;
  amount: bigint;
  token: string;
  release_condition: C;
  max_fee: bigint;
}

/**
 * Build the argument object for the escrow contract's `deposit_with_max_fee`
 * call. Always use this instead of plain `deposit` in user-signed flows.
 */
export function buildDepositWithMaxFeeArgs<C>(
  args: Omit<DepositWithMaxFeeArgs<C>, 'max_fee'>,
  quotedFee: bigint,
  toleranceBps: number = DEFAULT_MAX_FEE_TOLERANCE_BPS,
): DepositWithMaxFeeArgs<C> {
  if (args.amount <= 0n) throw new Error('Deposit amount must be positive');
  return { ...args, max_fee: computeMaxFee(quotedFee, toleranceBps) };
}
/**
 * Soroban Simulation Service Wrapper
 *
 * Wraps the core simulate-before-sign logic for mobile-specific use cases.
 * Handles network configuration and provides a simpler API for the UI layer.
 */

import { getNetworkConfig } from '@/lib/config/network';
import { simulateForFeeEstimate, SimulateForFeeParams, SimulationOutcome } from '@/lib/soroban/simulate-before-sign';

// ── Types ──────────────────────────────────────────────────────────────────────

export interface MobileFeeEstimate {
  success: true;
  totalFeeLumens: number;
  resourceFeeLumens: number;
  inclusionFeeLumens: number;
  cpuInsns: string;
  memBytes: string;
  totalFeeXlm: string;
}

export interface MobileSimulationError {
  success: false;
  error: string;
  rawError?: string;
}

export type MobileSimulationOutcome = MobileFeeEstimate | MobileSimulationError;

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * Run simulation for a transfer transaction and return fee breakdown.
 *
 * This wraps the core simulation function with mobile-specific error handling
 * and converts the outcome to a simpler interface.
 */
export async function simulateTransferForFeeEstimate(
  params: SimulateForFeeParams,
): Promise<MobileSimulationOutcome> {
  const outcome = await simulateForFeeEstimate(params);

  if (!outcome.success) {
    return {
      success: false,
      error: outcome.error,
      rawError: outcome.rawError,
    };
  }

  return {
    success: true,
    totalFeeLumens: outcome.totalFeeLumens,
    resourceFeeLumens: outcome.resourceFeeLumens,
    inclusionFeeLumens: outcome.inclusionFeeLumens,
    cpuInsns: outcome.cpuInsns,
    memBytes: outcome.memBytes,
    totalFeeXlm: outcome.totalFeeXlm,
  };
}

/**
 * Run simulation with default network config.
 * Convenience wrapper for mobile app usage.
 */
export async function simulateTransaction(
  contractId: string,
  method: string,
  args: unknown[],
  sourceAccount: string,
): Promise<MobileSimulationOutcome> {
  return simulateTransferForFeeEstimate({
    contractId,
    method,
    args,
    sourceAccount,
  });
}

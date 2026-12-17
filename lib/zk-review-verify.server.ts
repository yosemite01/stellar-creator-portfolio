/**
 * Server-side verification of anonymous review proofs (#1905).
 *
 * A review is accepted only when:
 *  1. the proof is a well-formed Groth16 proof object (hex- or JSON-encoded);
 *  2. the nullifier is one of the proof's public signals (so it is bound to
 *     the proof and can't be swapped);
 *  3. snarkjs `groth16.verify` accepts it against the review circuit's
 *     verification key (ZK_REVIEW_VKEY_JSON or ZK_REVIEW_VKEY_PATH);
 *  4. the nullifier has never been used (ZKNullifier, unique constraint).
 *
 * The verifier fails closed: no verification key or no snarkjs → reject.
 * The SHA-256 "mock proof" from tests is not a Groth16 proof and is rejected.
 */

import { readFile } from 'fs/promises';
import { prisma } from '@/lib/prisma';

export interface ReviewProofSubmission {
  proof: string;
  publicSignals: string[];
  nullifier: string;
}

export type Groth16Verifier = (
  vkey: unknown,
  publicSignals: string[],
  proof: Record<string, unknown>,
) => Promise<boolean>;

export type ReviewProofVerdict =
  | { ok: true }
  | { ok: false; reason: 'malformed_proof' | 'nullifier_not_bound' | 'invalid_proof' | 'verifier_unavailable' | 'nullifier_reused' };

export interface NullifierStore {
  /** Atomically records the nullifier; returns false if it already existed. */
  claim(nullifier: string): Promise<boolean>;
}

export const prismaNullifierStore: NullifierStore = {
  async claim(nullifier) {
    try {
      await prisma.zKNullifier.create({ data: { nullifier } });
      return true;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') return false;
      throw err;
    }
  },
};

export function decodeGroth16Proof(proof: string): Record<string, unknown> | null {
  try {
    const text = /^(0x)?[0-9a-fA-F]+$/.test(proof) && proof.length % 2 === 0
      ? Buffer.from(proof.replace(/^0x/, ''), 'hex').toString('utf8')
      : proof;
    const obj = JSON.parse(text) as Record<string, unknown>;
    if (!Array.isArray(obj.pi_a) || !Array.isArray(obj.pi_b) || !Array.isArray(obj.pi_c)) return null;
    return obj;
  } catch {
    return null;
  }
}

let cachedVkey: unknown;

async function loadVerificationKey(): Promise<unknown | null> {
  if (cachedVkey) return cachedVkey;
  if (process.env.ZK_REVIEW_VKEY_JSON) {
    cachedVkey = JSON.parse(process.env.ZK_REVIEW_VKEY_JSON);
  } else if (process.env.ZK_REVIEW_VKEY_PATH) {
    cachedVkey = JSON.parse(await readFile(process.env.ZK_REVIEW_VKEY_PATH, 'utf8'));
  } else {
    return null;
  }
  return cachedVkey;
}

/** Default verifier: snarkjs groth16.verify, loaded at runtime (not bundled). */
export const snarkjsVerifier: Groth16Verifier = async (vkey, publicSignals, proof) => {
  const moduleName = 'snarkjs';
  const snarkjs = (await import(/* webpackIgnore: true */ moduleName)) as {
    groth16: { verify: (v: unknown, s: string[], p: unknown) => Promise<boolean> };
  };
  return snarkjs.groth16.verify(vkey, publicSignals, proof);
};

export async function verifyReviewProof(
  submission: ReviewProofSubmission,
  deps: {
    verifier?: Groth16Verifier;
    vkey?: unknown;
    nullifiers?: NullifierStore;
  } = {},
): Promise<ReviewProofVerdict> {
  const proof = decodeGroth16Proof(submission.proof);
  if (!proof) return { ok: false, reason: 'malformed_proof' };
  if (!/^[0-9a-f]{64}$/.test(submission.nullifier) || !submission.publicSignals.includes(submission.nullifier)) {
    return { ok: false, reason: 'nullifier_not_bound' };
  }

  let valid: boolean;
  try {
    const vkey = deps.vkey ?? (await loadVerificationKey());
    if (!vkey) return { ok: false, reason: 'verifier_unavailable' };
    valid = await (deps.verifier ?? snarkjsVerifier)(vkey, submission.publicSignals, proof);
  } catch {
    return { ok: false, reason: 'verifier_unavailable' };
  }
  if (!valid) return { ok: false, reason: 'invalid_proof' };

  const fresh = await (deps.nullifiers ?? prismaNullifierStore).claim(submission.nullifier);
  if (!fresh) return { ok: false, reason: 'nullifier_reused' };
  return { ok: true };
}

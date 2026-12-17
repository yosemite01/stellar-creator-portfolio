import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { verifyReviewProof, type NullifierStore } from './zk-review-verify.server';

const nullifier = 'a'.repeat(64);
const groth16 = JSON.stringify({ pi_a: ['1', '2', '1'], pi_b: [['1', '2'], ['3', '4'], ['1', '0']], pi_c: ['5', '6', '1'], protocol: 'groth16' });
const proofHex = Buffer.from(groth16).toString('hex');

function memoryNullifiers(): NullifierStore {
  const used = new Set<string>();
  return {
    async claim(n) {
      if (used.has(n)) return false;
      used.add(n);
      return true;
    },
  };
}

describe('verifyReviewProof (#1905)', () => {
  const base = { proof: proofHex, publicSignals: ['bounty-1', '5', nullifier], nullifier };

  it('accepts a proof the Groth16 verifier accepts, once', async () => {
    const nullifiers = memoryNullifiers();
    const verifier = vi.fn().mockResolvedValue(true);
    expect(await verifyReviewProof(base, { verifier, vkey: {}, nullifiers })).toEqual({ ok: true });
    expect(await verifyReviewProof(base, { verifier, vkey: {}, nullifiers })).toEqual({ ok: false, reason: 'nullifier_reused' });
  });

  it('rejects a forged proof', async () => {
    const verifier = vi.fn().mockResolvedValue(false);
    expect(await verifyReviewProof(base, { verifier, vkey: {}, nullifiers: memoryNullifiers() })).toEqual({
      ok: false,
      reason: 'invalid_proof',
    });
  });

  it('rejects the SHA-256 mock proof without calling the verifier', async () => {
    const verifier = vi.fn().mockResolvedValue(true);
    const res = await verifyReviewProof({ ...base, proof: 'b'.repeat(64) }, { verifier, vkey: {}, nullifiers: memoryNullifiers() });
    expect(res).toEqual({ ok: false, reason: 'malformed_proof' });
    expect(verifier).not.toHaveBeenCalled();
  });

  it('rejects a nullifier that is not a public signal', async () => {
    const res = await verifyReviewProof(
      { ...base, publicSignals: ['bounty-1', '5'] },
      { verifier: vi.fn().mockResolvedValue(true), vkey: {}, nullifiers: memoryNullifiers() },
    );
    expect(res).toEqual({ ok: false, reason: 'nullifier_not_bound' });
  });

  it('fails closed with no verification key configured', async () => {
    delete process.env.ZK_REVIEW_VKEY_JSON;
    delete process.env.ZK_REVIEW_VKEY_PATH;
    const res = await verifyReviewProof(base, { verifier: vi.fn().mockResolvedValue(true), nullifiers: memoryNullifiers() });
    expect(res).toEqual({ ok: false, reason: 'verifier_unavailable' });
  });
});

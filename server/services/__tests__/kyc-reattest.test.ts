import { describe, expect, it, vi } from 'vitest';
import { needsReattest, reattestExpiringKyc } from '../kyc-reattest';

describe('kyc-reattest expiry and revocation handling', () => {
  const nowSecs = 1_700_000_000;

  it('requires re-attestation when attestation is expired or invalid', () => {
    expect(needsReattest(null, nowSecs, 30)).toBe(true);
    expect(needsReattest({ expiresAt: nowSecs - 10, valid: false }, nowSecs, 30)).toBe(true);
    expect(needsReattest({ expiresAt: nowSecs + 100, valid: true }, nowSecs, 30)).toBe(true);
    expect(needsReattest({ expiresAt: nowSecs + 60 * 86_400, valid: true }, nowSecs, 30)).toBe(false);
  });

  it('does not re-attest explicitly revoked attestations and invokes onRevoked', async () => {
    const onRevoked = vi.fn().mockResolvedValue(undefined);
    const reattest = vi.fn().mockResolvedValue('0xtx');

    const result = await reattestExpiringKyc(
      {
        listCandidates: async () => [
          { id: 'sub-revoked', walletAddress: 'GUSER_REVOKED' },
          { id: 'sub-expired', walletAddress: 'GUSER_EXPIRED' },
        ],
        readAttestation: async (wallet) => {
          if (wallet === 'GUSER_REVOKED') {
            return { expiresAt: nowSecs + 100_000, valid: false, revoked: true };
          }
          return { expiresAt: nowSecs - 1, valid: false };
        },
        reattest,
        onRevoked,
        now: () => new Date(nowSecs * 1000),
      },
      30,
    );

    expect(result).toEqual({
      checked: 2,
      reattested: 1,
      revoked: 1,
      failed: 0,
      skipped: 0,
    });
    expect(onRevoked).toHaveBeenCalledTimes(1);
    expect(onRevoked).toHaveBeenCalledWith({
      id: 'sub-revoked',
      walletAddress: 'GUSER_REVOKED',
    });
    expect(reattest).toHaveBeenCalledTimes(1);
  });
});

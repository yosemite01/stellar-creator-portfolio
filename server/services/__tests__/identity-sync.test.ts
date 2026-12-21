/**
 * Tests for server/services/identity-sync.ts and identity-contract.ts
 * parseKycAttestation — Issue #1971
 *
 * Covers:
 *  - submissionIdHash: produces a 32-byte SHA-256 Uint8Array.
 *  - reconcileSubmission: all ReconcileAction paths.
 *  - reconcileKycSubmissions: pagination and aggregate counts.
 *  - applyIdentityEvent: idempotency, unknown wallet, verified/revoked paths.
 *  - parseKycAttestation (identity-contract): expiry logic.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// Stub heavy dependencies before any service import resolves them
vi.mock('@/lib/generated/prisma/client', () => ({ Prisma: {} }))
vi.mock('@/server/stellar/client', () => ({ stellarClient: { rpc: {}, config: {} } }))
vi.mock('@/server/stellar/contract', () => ({ contractService: { invokeContractMethod: vi.fn() } }))
vi.mock('@/server/stellar/types', () => ({ LocalSigner: class {} }))
vi.mock('@/server/services/kms', () => ({ getSecret: vi.fn().mockResolvedValue('a'.repeat(64)) }))
vi.mock('@/lib/kyc-commitment', () => ({
  KycLevel: { Basic: 0 },
  deriveKycSalt: vi.fn().mockReturnValue(Buffer.alloc(32)),
  kycCommitment: vi.fn().mockReturnValue(Buffer.alloc(32)),
}))
vi.mock('@/lib/config/network', () => ({ getNetworkConfig: vi.fn().mockReturnValue({ rpcUrl: '', passphrase: '' }) }))
vi.mock('@stellar/stellar-sdk', () => ({
  Contract: class { call() {} },
  Keypair: { fromSecret: () => ({ publicKey: () => 'GPUB' }) },
  TransactionBuilder: class { addOperation() { return this } setTimeout() { return this } build() { return {} } },
  nativeToScVal: vi.fn(),
  rpc: { Server: class {}, Api: { isSimulationError: () => false } },
  scValToNative: vi.fn(),
  Address: { fromString: vi.fn() },
  Account: class {},
  xdr: {},
}))

import {
  submissionIdHash,
  reconcileSubmission,
  reconcileKycSubmissions,
  applyIdentityEvent,
  type KycRow,
  type IdentitySyncDeps,
} from '../identity-sync'

import { parseKycAttestation } from '../identity-contract'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeDeps(overrides: Partial<IdentitySyncDeps> = {}): IdentitySyncDeps {
  return {
    listSubmissions: vi.fn().mockResolvedValue([]),
    findByWallet: vi.fn().mockResolvedValue(null),
    markOnChain: vi.fn().mockResolvedValue(undefined),
    isAttested: vi.fn().mockResolvedValue(false),
    verify: vi.fn().mockResolvedValue('0xtxhash'),
    revoke: vi.fn().mockResolvedValue('0xrevoketx'),
    log: vi.fn(),
    ...overrides,
  }
}

function approvedRow(overrides: Partial<KycRow> = {}): KycRow {
  return {
    id: 'sub-1',
    status: 'APPROVED',
    verifiedOnChain: false,
    walletAddress: 'GWALLET',
    ...overrides,
  }
}

// ── submissionIdHash ──────────────────────────────────────────────────────────

describe('submissionIdHash', () => {
  it('returns a 32-byte digest', () => {
    const hash = submissionIdHash('some-id')
    expect(hash.byteLength).toBe(32)
  })

  it('is deterministic for the same input', () => {
    expect(submissionIdHash('abc')).toEqual(submissionIdHash('abc'))
  })

  it('produces different hashes for different ids', () => {
    expect(submissionIdHash('id-1')).not.toEqual(submissionIdHash('id-2'))
  })
})

// ── reconcileSubmission ───────────────────────────────────────────────────────

describe('reconcileSubmission', () => {
  it('returns "skipped-no-wallet" for a row without a wallet', async () => {
    const row: KycRow = { id: 's1', status: 'PENDING', verifiedOnChain: false, walletAddress: null }
    const deps = makeDeps()
    expect(await reconcileSubmission(row, deps)).toBe('skipped-no-wallet')
    expect(deps.markOnChain).not.toHaveBeenCalled()
  })

  it('clears verifiedOnChain flag when wallet is null but flag is true', async () => {
    const row: KycRow = { id: 's2', status: 'PENDING', verifiedOnChain: true, walletAddress: null }
    const deps = makeDeps()
    const action = await reconcileSubmission(row, deps)
    expect(action).toBe('db-marked-unverified')
    expect(deps.markOnChain).toHaveBeenCalledWith('s2', false)
  })

  it('returns "in-sync" when chain and DB agree', async () => {
    const deps = makeDeps({ isAttested: vi.fn().mockResolvedValue(true) })
    const row = approvedRow({ verifiedOnChain: true })
    expect(await reconcileSubmission(row, deps)).toBe('in-sync')
  })

  it('verifies on-chain when APPROVED but not attested', async () => {
    const deps = makeDeps({
      isAttested: vi.fn()
        .mockResolvedValueOnce(false) // first call: not yet attested
        .mockResolvedValueOnce(true),  // second call: confirmed after verify()
    })
    const row = approvedRow()
    const action = await reconcileSubmission(row, deps)
    expect(action).toBe('verified-on-chain')
    expect(deps.verify).toHaveBeenCalled()
    expect(deps.markOnChain).toHaveBeenCalledWith('sub-1', true, '0xtxhash')
  })

  it('returns "failed" when verify tx does not land', async () => {
    const deps = makeDeps({
      isAttested: vi.fn().mockResolvedValue(false), // never confirms
    })
    const row = approvedRow()
    const action = await reconcileSubmission(row, deps)
    expect(action).toBe('failed')
  })

  it('revokes when attested but should not be (non-APPROVED status)', async () => {
    const deps = makeDeps({ isAttested: vi.fn().mockResolvedValue(true) })
    const row = approvedRow({ status: 'REJECTED', verifiedOnChain: true })
    const action = await reconcileSubmission(row, deps)
    expect(action).toBe('revoked-on-chain')
    expect(deps.revoke).toHaveBeenCalledWith('GWALLET')
  })

  it('corrects DB when attested but flag is false (db-marked-verified)', async () => {
    const deps = makeDeps({ isAttested: vi.fn().mockResolvedValue(true) })
    // Status is PENDING so it should NOT be attested — but the row says not on-chain.
    // Chain says attested=true, row.verifiedOnChain=false => drift => db-marked-verified.
    const row: KycRow = { id: 's3', status: 'APPROVED', verifiedOnChain: false, walletAddress: 'GWALLET' }
    // Both isAttested calls return true: shouldBeAttested is true, attested is true → in-sync unless drift.
    // For db-marked-verified we need attested=true, verifiedOnChain=false with status APPROVED
    // but the first branch (should=true, !attested) won't fire. We need the drift branch.
    // Set up: should NOT be attested (status=PENDING) but IS attested — revoke path, not db-marked-verified.
    // Actually db-marked-verified fires when shouldBeAttested=true, attested=true, row.verifiedOnChain=false.
    // Let's re-read: attested===row.verifiedOnChain false → markOnChain(id, true) → 'db-marked-verified'
    const depsFixed = makeDeps({
      isAttested: vi.fn().mockResolvedValue(true),
    })
    // row: approved + not on chain flag → first branch fires (shouldBeAttested && !attested) is false (attested=true)
    // second branch (!shouldBeAttested && attested) is false (shouldBeAttested=true)
    // third branch (attested !== row.verifiedOnChain) → true !== false → markOnChain(id, true) → 'db-marked-verified'
    expect(await reconcileSubmission(row, depsFixed)).toBe('db-marked-verified')
    expect(depsFixed.markOnChain).toHaveBeenCalledWith('s3', true)
  })

  it('handles errors gracefully and returns "failed"', async () => {
    const deps = makeDeps({
      isAttested: vi.fn().mockRejectedValue(new Error('RPC down')),
    })
    const row = approvedRow()
    expect(await reconcileSubmission(row, deps)).toBe('failed')
  })
})

// ── reconcileKycSubmissions ───────────────────────────────────────────────────

describe('reconcileKycSubmissions', () => {
  it('returns zero counts when there are no submissions', async () => {
    const deps = makeDeps({ listSubmissions: vi.fn().mockResolvedValue([]) })
    const counts = await reconcileKycSubmissions(deps)
    expect(counts['in-sync']).toBe(0)
    expect(counts.failed).toBe(0)
  })

  it('paginates until a short page is returned', async () => {
    const page1 = [approvedRow({ id: 'a' }), approvedRow({ id: 'b' })]
    const page2 = [approvedRow({ id: 'c' })]
    const listSubmissions = vi.fn()
      .mockResolvedValueOnce(page1)
      .mockResolvedValueOnce(page2)

    const deps = makeDeps({
      listSubmissions,
      isAttested: vi.fn().mockResolvedValue(true),
    })
    const counts = await reconcileKycSubmissions(deps, 2)
    expect(listSubmissions).toHaveBeenCalledTimes(2)
    // All three rows were APPROVED + attested=true, verifiedOnChain=false => db-marked-verified
    expect(counts['db-marked-verified']).toBe(3)
  })

  it('accumulates counts across pages', async () => {
    const rows = [
      approvedRow({ id: 'r1', walletAddress: null }),
      approvedRow({ id: 'r2', walletAddress: 'GW' }),
    ]
    const listSubmissions = vi.fn().mockResolvedValueOnce(rows).mockResolvedValueOnce([])
    const deps = makeDeps({
      listSubmissions,
      isAttested: vi.fn().mockResolvedValue(false),
    })
    // r1: no wallet → skipped-no-wallet; r2: approved, not attested → verified-on-chain (if tx lands)
    // but isAttested always returns false so tx never lands → failed
    const counts = await reconcileKycSubmissions(deps, 10)
    expect(counts['skipped-no-wallet']).toBe(1)
  })
})

// ── applyIdentityEvent ────────────────────────────────────────────────────────

describe('applyIdentityEvent', () => {
  it('marks row as verified on "verified" event', async () => {
    const markOnChain = vi.fn().mockResolvedValue(undefined)
    const findByWallet = vi.fn().mockResolvedValue({
      id: 'sub-1', verifiedOnChain: false, walletAddress: 'GW', status: 'APPROVED',
    })
    const result = await applyIdentityEvent(
      { action: 'verified', walletAddress: 'GW' },
      { findByWallet, markOnChain, log: vi.fn() },
    )
    expect(result).toBe(true)
    expect(markOnChain).toHaveBeenCalledWith('sub-1', true)
  })

  it('marks row as unverified on "revoked" event', async () => {
    const markOnChain = vi.fn().mockResolvedValue(undefined)
    const findByWallet = vi.fn().mockResolvedValue({
      id: 'sub-2', verifiedOnChain: true, walletAddress: 'GW2', status: 'APPROVED',
    })
    const result = await applyIdentityEvent(
      { action: 'revoked', walletAddress: 'GW2' },
      { findByWallet, markOnChain, log: vi.fn() },
    )
    expect(result).toBe(true)
    expect(markOnChain).toHaveBeenCalledWith('sub-2', false)
  })

  it('is idempotent: does nothing when flag already matches event', async () => {
    const markOnChain = vi.fn()
    const findByWallet = vi.fn().mockResolvedValue({
      id: 'sub-3', verifiedOnChain: true, walletAddress: 'GW3', status: 'APPROVED',
    })
    const result = await applyIdentityEvent(
      { action: 'verified', walletAddress: 'GW3' },
      { findByWallet, markOnChain, log: vi.fn() },
    )
    expect(result).toBe(false)
    expect(markOnChain).not.toHaveBeenCalled()
  })

  it('returns false for unknown wallet addresses', async () => {
    const markOnChain = vi.fn()
    const findByWallet = vi.fn().mockResolvedValue(null)
    const result = await applyIdentityEvent(
      { action: 'verified', walletAddress: 'UNKNOWN' },
      { findByWallet, markOnChain, log: vi.fn() },
    )
    expect(result).toBe(false)
    expect(markOnChain).not.toHaveBeenCalled()
  })

  it('ignores events with unrecognised action strings', async () => {
    const result = await applyIdentityEvent(
      { action: 'transferred', walletAddress: 'GW' },
      { findByWallet: vi.fn(), markOnChain: vi.fn(), log: vi.fn() },
    )
    expect(result).toBe(false)
  })
})

// ── parseKycAttestation (identity-contract) ───────────────────────────────────

describe('parseKycAttestation', () => {
  const nowSecs = 1_700_000_000

  it('returns null for null input', () => {
    expect(parseKycAttestation(null, nowSecs)).toBeNull()
  })

  it('returns null for expired attestation', () => {
    const result = parseKycAttestation(
      { level: 1, attested_at: nowSecs - 100, expires_at: nowSecs - 1 },
      nowSecs,
    )
    expect(result).toBeNull()
  })

  it('returns attestation when not expired', () => {
    const result = parseKycAttestation(
      { level: 1, attested_at: nowSecs - 100, expires_at: nowSecs + 1000 },
      nowSecs,
    )
    expect(result).not.toBeNull()
    expect(result?.level).toBe(1)
    expect(result?.expiresAt).toBe(nowSecs + 1000)
  })

  it('treats expiresAt === nowSecs as still valid', () => {
    const result = parseKycAttestation(
      { level: 2, attested_at: 0, expires_at: nowSecs },
      nowSecs,
    )
    expect(result).not.toBeNull()
  })
})

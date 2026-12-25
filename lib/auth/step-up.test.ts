import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHash, generateKeyPairSync, sign } from 'crypto';
import {
  __resetUsedChallenges,
  createRegistrationChallenge,
  createStepUpChallenge,
  verifyRegistration,
  isValidStepUpToken,
  verifyStepUpAssertion,
  type CredentialStore,
  type StoredCredential,
} from './step-up';

process.env.STEP_UP_SECRET = 'test-step-up-secret';
process.env.NEXTAUTH_URL = 'https://admin.example.com';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const cred: StoredCredential = {
  credentialId: Buffer.from('cred-1').toString('base64url'),
  publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  counter: 0,
};

function store(): CredentialStore & { counter: number } {
  const s = {
    counter: 0,
    async listForUser(userId: string) {
      return userId === 'admin-1' ? [{ ...cred, counter: s.counter }] : [];
    },
    async updateCounter(_id: string, c: number) {
      s.counter = c;
    },
  };
  return s;
}

function assertion(challenge: string, opts: { counter?: number; flags?: number; origin?: string } = {}) {
  const clientData = Buffer.from(
    JSON.stringify({
      type: 'webauthn.get',
      challenge: Buffer.from(challenge).toString('base64url'),
      origin: opts.origin ?? 'https://admin.example.com',
    }),
  );
  const rpIdHash = createHash('sha256').update('admin.example.com').digest();
  const ctr = Buffer.alloc(4);
  ctr.writeUInt32BE(opts.counter ?? 1);
  const authData = Buffer.concat([rpIdHash, Buffer.from([opts.flags ?? 0x05]), ctr]);
  const sig = sign('sha256', Buffer.concat([authData, createHash('sha256').update(clientData).digest()]), privateKey);
  return {
    credentialId: cred.credentialId,
    clientDataJSON: clientData.toString('base64url'),
    authenticatorData: authData.toString('base64url'),
    signature: sig.toString('base64url'),
  };
}

describe('admin WebAuthn step-up (#1904)', () => {
  beforeEach(() => __resetUsedChallenges());

  it('accepts a valid assertion once and issues an action-bound token', async () => {
    const s = store();
    const { challenge } = createStepUpChallenge('admin-1', 'PAYOUT_APPROVAL', [cred]);
    const a = assertion(challenge);
    const res = await verifyStepUpAssertion('admin-1', 'PAYOUT_APPROVAL', a, s);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(isValidStepUpToken(res.token, 'admin-1', 'PAYOUT_APPROVAL')).toBe(true);
    expect(isValidStepUpToken(res.token, 'admin-1', 'ROLE_PROMOTION')).toBe(false);
    expect(isValidStepUpToken(res.token, 'admin-2', 'PAYOUT_APPROVAL')).toBe(false);

    // replaying the same assertion/challenge is rejected
    const replay = await verifyStepUpAssertion('admin-1', 'PAYOUT_APPROVAL', assertion(challenge, { counter: 2 }), s);
    expect(replay).toEqual({ ok: false, reason: 'challenge already used' });
  });

  it('expires step-up tokens', async () => {
    const s = store();
    const { challenge } = createStepUpChallenge('admin-1', 'ACCOUNT_SUSPENSION', [cred]);
    const res = await verifyStepUpAssertion('admin-1', 'ACCOUNT_SUSPENSION', assertion(challenge), s);
    if (!res.ok) throw new Error(res.reason);
    expect(isValidStepUpToken(res.token, 'admin-1', 'ACCOUNT_SUSPENSION', Date.now() + 10 * 60 * 1000)).toBe(false);
  });

  it('rejects missing tokens, forged signatures, wrong origin and missing UV', async () => {
    expect(isValidStepUpToken(undefined, 'admin-1', 'PAYOUT_APPROVAL')).toBe(false);
    expect(isValidStepUpToken('forged.token', 'admin-1', 'PAYOUT_APPROVAL')).toBe(false);

    const s = store();
    const { challenge } = createStepUpChallenge('admin-1', 'PAYOUT_APPROVAL', [cred]);
    const bad = { ...assertion(challenge), signature: assertion('other').signature };
    expect((await verifyStepUpAssertion('admin-1', 'PAYOUT_APPROVAL', bad, s)).ok).toBe(false);
    expect(
      (await verifyStepUpAssertion('admin-1', 'PAYOUT_APPROVAL', assertion(challenge, { origin: 'https://evil.test' }), s)).ok,
    ).toBe(false);
    expect(
      (await verifyStepUpAssertion('admin-1', 'PAYOUT_APPROVAL', assertion(challenge, { flags: 0x01 }), s)).ok,
    ).toBe(false);
  });

  it('rejects a challenge issued for another action or user', async () => {
    const s = store();
    const { challenge } = createStepUpChallenge('admin-1', 'ROLE_PROMOTION', [cred]);
    expect((await verifyStepUpAssertion('admin-1', 'PAYOUT_APPROVAL', assertion(challenge), s)).ok).toBe(false);
    expect((await verifyStepUpAssertion('admin-2', 'ROLE_PROMOTION', assertion(challenge), s)).ok).toBe(false);
  });
});

describe('requireStepUpAuthentication', () => {
  it('throws a typed 403 when no step-up proof is present', async () => {
    vi.doMock('@/server/services/audit', () => ({ writeAuditLog: vi.fn().mockResolvedValue(null) }));
    vi.doMock('@/lib/prisma', () => ({ prisma: {} }));
    vi.doMock('next-auth', () => ({ getServerSession: vi.fn() }));
    vi.doMock('@/lib/auth/config', () => ({ authOptions: {} }));
    const { requireStepUpAuthentication, StepUpRequiredError } = await import('./admin-auth');
    await expect(requireStepUpAuthentication('admin-1', 'PAYOUT_APPROVAL', null)).rejects.toBeInstanceOf(
      StepUpRequiredError,
    );
    await expect(requireStepUpAuthentication('admin-1', 'PAYOUT_APPROVAL', null)).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('admin security-key registration (#1904)', () => {
  beforeEach(() => __resetUsedChallenges());

  function registration(challenge: string, opts: { origin?: string; flags?: number; key?: Buffer; type?: string } = {}) {
    const clientData = Buffer.from(
      JSON.stringify({
        type: opts.type ?? 'webauthn.create',
        challenge: Buffer.from(challenge).toString('base64url'),
        origin: opts.origin ?? 'https://admin.example.com',
      }),
    );
    const rpIdHash = createHash('sha256').update('admin.example.com').digest();
    const authData = Buffer.concat([rpIdHash, Buffer.from([opts.flags ?? 0x05]), Buffer.alloc(4)]);
    return {
      credentialId: Buffer.from('new-cred').toString('base64url'),
      clientDataJSON: clientData.toString('base64url'),
      authenticatorData: authData.toString('base64url'),
      publicKey: (opts.key ?? publicKey.export({ format: 'der', type: 'spki' })).toString('base64url'),
      publicKeyAlgorithm: -7,
    };
  }

  const user = { id: 'admin-1', name: 'admin@example.com', displayName: 'Admin' };

  it('stores a P-256 key once for the admin the challenge was issued to', () => {
    const { challenge, pubKeyCredParams } = createRegistrationChallenge(user, []);
    expect(pubKeyCredParams).toEqual([{ type: 'public-key', alg: -7 }]);
    const payload = registration(challenge);
    const ok = verifyRegistration('admin-1', payload);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.credential.publicKey).toBe(cred.publicKey);
    expect(verifyRegistration('admin-1', payload)).toEqual({ ok: false, reason: 'challenge already used' });
  });

  it('rejects another user, wrong origin, wrong ceremony, missing UV and non-P-256 keys', () => {
    const c = () => createRegistrationChallenge(user, []).challenge;
    expect(verifyRegistration('admin-2', registration(c())).ok).toBe(false);
    expect(verifyRegistration('admin-1', registration(c(), { origin: 'https://evil.example' })).ok).toBe(false);
    expect(verifyRegistration('admin-1', registration(c(), { type: 'webauthn.get' })).ok).toBe(false);
    expect(verifyRegistration('admin-1', registration(c(), { flags: 0x01 })).ok).toBe(false);
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'der', type: 'spki' });
    expect(verifyRegistration('admin-1', registration(c(), { key: rsa }))).toEqual({
      ok: false,
      reason: 'public key is not P-256',
    });
  });
});

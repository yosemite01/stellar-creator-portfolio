/**
 * Admin step-up authentication (WebAuthn) for privileged actions (#1904).
 *
 * Flow
 * ────
 * 1. `GET /api/admin/step-up?action=PAYOUT_APPROVAL` → `createStepUpChallenge`
 *    returns a challenge bound to (admin user, action, expiry) plus the
 *    admin's registered credential ids. The challenge is an HMAC-signed,
 *    stateless token, so it cannot be forged or replayed for another
 *    user/action.
 * 2. The browser runs `navigator.credentials.get()` and POSTs the assertion.
 *    `verifyStepUpAssertion` checks clientDataJSON (type, challenge, origin),
 *    the RP id hash, User Present + User Verified flags, the ES256 signature
 *    against the stored public key, and the sign counter. Each challenge is
 *    single-use.
 * 3. On success a short-lived step-up token (bound to user + action) is set
 *    as an httpOnly cookie, so repeat actions within STEP_UP_TTL_MS don't
 *    prompt again.
 * 4. `requireStepUpAuthentication` (lib/auth/admin-auth.ts) throws a typed
 *    403 `StepUpRequiredError` unless a valid token is present.
 *
 * Every success and failure is written to the audit log.
 */

import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from 'crypto';

export type StepUpAction =
  | 'PAYOUT_APPROVAL'
  | 'ACCOUNT_SUSPENSION'
  | 'ROLE_PROMOTION'
  | 'CREDENTIAL_REGISTRATION';

export const STEP_UP_ACTIONS: readonly StepUpAction[] = [
  'PAYOUT_APPROVAL',
  'ACCOUNT_SUSPENSION',
  'ROLE_PROMOTION',
  'CREDENTIAL_REGISTRATION',
];

export const STEP_UP_COOKIE = 'admin_step_up';

/** One cookie per action so a payout step-up can't authorize a role promotion. */
export function stepUpCookieName(action: StepUpAction): string {
  return `${STEP_UP_COOKIE}_${action.toLowerCase()}`;
}
export const STEP_UP_TTL_MS = 5 * 60 * 1000;
export const CHALLENGE_TTL_MS = 2 * 60 * 1000;

/** Typed 403 raised when a privileged action lacks a valid step-up proof. */
export class StepUpRequiredError extends Error {
  readonly status = 403;
  readonly code = 'STEP_UP_REQUIRED';
  constructor(
    readonly action: StepUpAction,
    reason: string,
  ) {
    super(`Forbidden: step-up authentication required for ${action} (${reason})`);
    this.name = 'StepUpRequiredError';
  }
}

export interface StoredCredential {
  credentialId: string; // base64url
  publicKey: string; // base64 DER SubjectPublicKeyInfo (P-256)
  counter: number;
}

export interface StepUpAssertion {
  credentialId: string; // base64url
  clientDataJSON: string; // base64url
  authenticatorData: string; // base64url
  signature: string; // base64url (DER ECDSA)
}

export interface CredentialStore {
  listForUser(userId: string): Promise<StoredCredential[]>;
  updateCounter(credentialId: string, counter: number): Promise<void>;
}

// ── helpers ─────────────────────────────────────────────────────────────────

function b64urlEncode(buf: Buffer): string {
  return buf.toString('base64url');
}

function b64urlDecode(s: string): Buffer {
  return Buffer.from(s, 'base64url');
}

function secret(): string {
  const s = process.env.STEP_UP_SECRET || process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error('STEP_UP_SECRET (or NEXTAUTH_SECRET) must be configured');
  return s;
}

function sign(payload: string): string {
  return b64urlEncode(createHmac('sha256', secret()).update(payload).digest());
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** `<base64url(json)>.<hmac>` */
function seal(kind: string, data: Record<string, unknown>): string {
  const body = b64urlEncode(Buffer.from(JSON.stringify({ k: kind, ...data })));
  return `${body}.${sign(body)}`;
}

function unseal<T extends Record<string, unknown>>(kind: string, token: string): T | null {
  const [body, mac] = token.split('.');
  if (!body || !mac || !safeEqual(mac, sign(body))) return null;
  try {
    const data = JSON.parse(b64urlDecode(body).toString('utf8')) as T & { k?: string };
    return data.k === kind ? data : null;
  } catch {
    return null;
  }
}

export function expectedOrigin(): string {
  return new URL(process.env.WEBAUTHN_ORIGIN || process.env.NEXTAUTH_URL || 'http://localhost:3000').origin;
}

export function expectedRpId(): string {
  return process.env.WEBAUTHN_RP_ID || new URL(expectedOrigin()).hostname;
}

// ── single-use challenge tracking ───────────────────────────────────────────

const usedChallenges = new Map<string, number>();

function markChallengeUsed(nonce: string, exp: number): boolean {
  const now = Date.now();
  for (const [n, e] of usedChallenges) if (e < now) usedChallenges.delete(n);
  if (usedChallenges.has(nonce)) return false;
  usedChallenges.set(nonce, exp);
  return true;
}

// ── public API ──────────────────────────────────────────────────────────────

export function createStepUpChallenge(
  userId: string,
  action: StepUpAction,
  credentials: StoredCredential[],
  now = Date.now(),
) {
  const challenge = seal('chal', {
    u: userId,
    a: action,
    n: b64urlEncode(randomBytes(16)),
    e: now + CHALLENGE_TTL_MS,
  });
  return {
    challenge,
    rpId: expectedRpId(),
    timeout: CHALLENGE_TTL_MS,
    userVerification: 'required' as const,
    allowCredentials: credentials.map((c) => ({ type: 'public-key' as const, id: c.credentialId })),
  };
}

export type StepUpVerifyResult = { ok: true; token: string } | { ok: false; reason: string };

export async function verifyStepUpAssertion(
  userId: string,
  action: StepUpAction,
  assertion: StepUpAssertion,
  store: CredentialStore,
  now = Date.now(),
): Promise<StepUpVerifyResult> {
  let clientData: { type?: string; challenge?: string; origin?: string };
  try {
    clientData = JSON.parse(b64urlDecode(assertion.clientDataJSON).toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed clientDataJSON' };
  }
  if (clientData.type !== 'webauthn.get') return { ok: false, reason: 'wrong ceremony type' };
  if (clientData.origin !== expectedOrigin()) return { ok: false, reason: 'origin mismatch' };

  // The browser base64url-encodes the challenge bytes we handed it; our
  // challenge string itself is what we passed as those bytes.
  const challengeStr = clientData.challenge
    ? b64urlDecode(clientData.challenge).toString('utf8')
    : '';
  const chal = unseal<{ u: string; a: string; n: string; e: number }>('chal', challengeStr);
  if (!chal) return { ok: false, reason: 'invalid challenge' };
  if (chal.u !== userId || chal.a !== action) return { ok: false, reason: 'challenge bound to another user or action' };
  if (chal.e < now) return { ok: false, reason: 'challenge expired' };

  const credentials = await store.listForUser(userId);
  const cred = credentials.find((c) => c.credentialId === assertion.credentialId);
  if (!cred) return { ok: false, reason: 'unknown credential' };

  const authData = b64urlDecode(assertion.authenticatorData);
  if (authData.length < 37) return { ok: false, reason: 'malformed authenticatorData' };
  const rpIdHash = createHash('sha256').update(expectedRpId()).digest();
  if (!authData.subarray(0, 32).equals(rpIdHash)) return { ok: false, reason: 'rpId mismatch' };
  const flags = authData[32];
  if (!(flags & 0x01)) return { ok: false, reason: 'user not present' };
  if (!(flags & 0x04)) return { ok: false, reason: 'user not verified' };
  const counter = authData.readUInt32BE(33);

  const clientDataHash = createHash('sha256').update(b64urlDecode(assertion.clientDataJSON)).digest();
  const signed = Buffer.concat([authData, clientDataHash]);
  let valid = false;
  try {
    const key = createPublicKey({ key: Buffer.from(cred.publicKey, 'base64'), format: 'der', type: 'spki' });
    valid = verify('sha256', signed, key, b64urlDecode(assertion.signature));
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: 'bad signature' };

  if ((counter !== 0 || cred.counter !== 0) && counter <= cred.counter) {
    return { ok: false, reason: 'sign counter did not increase (possible cloned authenticator)' };
  }
  if (!markChallengeUsed(chal.n, chal.e)) return { ok: false, reason: 'challenge already used' };
  await store.updateCounter(cred.credentialId, counter);

  return { ok: true, token: issueStepUpToken(userId, action, now) };
}

export function issueStepUpToken(userId: string, action: StepUpAction, now = Date.now()): string {
  return seal('stepup', { u: userId, a: action, e: now + STEP_UP_TTL_MS });
}

export function isValidStepUpToken(
  token: string | undefined | null,
  userId: string,
  action: StepUpAction,
  now = Date.now(),
): boolean {
  if (!token) return false;
  const data = unseal<{ u: string; a: string; e: number }>('stepup', token);
  return !!data && data.u === userId && data.a === action && data.e > now;
}

// ── credential registration ─────────────────────────────────────────────────

/** COSE algorithm id for ES256 (ECDSA P-256 + SHA-256), the only one accepted. */
export const ES256 = -7;

export interface RegistrationPayload {
  credentialId: string; // base64url
  clientDataJSON: string; // base64url
  authenticatorData: string; // base64url (AuthenticatorAttestationResponse.getAuthenticatorData())
  publicKey: string; // base64url DER SPKI (AuthenticatorAttestationResponse.getPublicKey())
  publicKeyAlgorithm: number;
}

/**
 * WebAuthn creation options for registering an admin security key. The
 * challenge is sealed and bound to the admin, like step-up challenges.
 */
export function createRegistrationChallenge(
  user: { id: string; name: string; displayName: string },
  existingCredentialIds: string[],
  now = Date.now(),
) {
  const challenge = seal('reg', {
    u: user.id,
    n: b64urlEncode(randomBytes(16)),
    e: now + CHALLENGE_TTL_MS,
  });
  return {
    challenge,
    rp: { id: expectedRpId(), name: 'Stellar Creator Portfolio Admin' },
    user: { id: b64urlEncode(Buffer.from(user.id, 'utf8')), name: user.name, displayName: user.displayName },
    pubKeyCredParams: [{ type: 'public-key' as const, alg: ES256 }],
    timeout: CHALLENGE_TTL_MS,
    attestation: 'none' as const,
    authenticatorSelection: { userVerification: 'required' as const, residentKey: 'discouraged' as const },
    excludeCredentials: existingCredentialIds.map((id) => ({ type: 'public-key' as const, id })),
  };
}

export type RegistrationVerifyResult =
  | { ok: true; credential: StoredCredential }
  | { ok: false; reason: string };

/**
 * Verify a registration ceremony. Attestation is `none`, so the checks are
 * the sealed challenge (bound to this admin, unexpired, single use), the
 * ceremony type, origin, RP id hash, UP + UV flags, and that the key is a
 * P-256 ES256 public key.
 */
export function verifyRegistration(
  userId: string,
  payload: RegistrationPayload,
  now = Date.now(),
): RegistrationVerifyResult {
  let clientData: { type?: string; challenge?: string; origin?: string };
  try {
    clientData = JSON.parse(b64urlDecode(payload.clientDataJSON).toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed clientDataJSON' };
  }
  if (clientData.type !== 'webauthn.create') return { ok: false, reason: 'wrong ceremony type' };
  if (clientData.origin !== expectedOrigin()) return { ok: false, reason: 'origin mismatch' };

  const challengeStr = clientData.challenge ? b64urlDecode(clientData.challenge).toString('utf8') : '';
  const chal = unseal<{ u: string; n: string; e: number }>('reg', challengeStr);
  if (!chal) return { ok: false, reason: 'invalid challenge' };
  if (chal.u !== userId) return { ok: false, reason: 'challenge bound to another user' };
  if (chal.e < now) return { ok: false, reason: 'challenge expired' };

  const authData = b64urlDecode(payload.authenticatorData);
  if (authData.length < 37) return { ok: false, reason: 'malformed authenticatorData' };
  const rpIdHash = createHash('sha256').update(expectedRpId()).digest();
  if (!authData.subarray(0, 32).equals(rpIdHash)) return { ok: false, reason: 'rpId mismatch' };
  if (!(authData[32] & 0x01)) return { ok: false, reason: 'user not present' };
  if (!(authData[32] & 0x04)) return { ok: false, reason: 'user not verified' };

  if (payload.publicKeyAlgorithm !== ES256) return { ok: false, reason: 'unsupported algorithm' };
  const der = b64urlDecode(payload.publicKey);
  try {
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
      return { ok: false, reason: 'public key is not P-256' };
    }
  } catch {
    return { ok: false, reason: 'malformed public key' };
  }
  if (!markChallengeUsed(chal.n, chal.e)) return { ok: false, reason: 'challenge already used' };

  return {
    ok: true,
    credential: {
      credentialId: payload.credentialId,
      publicKey: der.toString('base64'),
      counter: authData.length >= 37 ? authData.readUInt32BE(33) : 0,
    },
  };
}

/** Test hook. */
export function __resetUsedChallenges(): void {
  usedChallenges.clear();
}

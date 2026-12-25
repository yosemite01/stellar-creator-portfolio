'use client';

/**
 * Browser WebAuthn client for admin step-up (#1904). It matches the
 * hand-rolled server in lib/auth/step-up.ts: challenges are opaque strings
 * whose UTF-8 bytes go to the authenticator, keys are ES256, and every
 * binary field travels as base64url.
 */

import type { StepUpAction } from './step-up';

function toB64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): ArrayBuffer {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function utf8(s: string): ArrayBuffer {
  return new TextEncoder().encode(s).buffer as ArrayBuffer;
}

export class WebAuthnClientError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'WebAuthnClientError';
  }
}

export function isWebAuthnSupported(): boolean {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;
}

function assertSupported() {
  if (!isWebAuthnSupported()) {
    throw new WebAuthnClientError('This browser does not support security keys (WebAuthn).', 'UNSUPPORTED');
  }
}

async function readError(res: Response, fallback: string): Promise<WebAuthnClientError> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (body.code === 'NO_CREDENTIAL') {
    return new WebAuthnClientError(
      'No security key is registered for your account. Register one under Admin → Security keys.',
      body.code,
    );
  }
  return new WebAuthnClientError(body.error ?? fallback, body.code);
}

function cancelled(e: unknown): WebAuthnClientError {
  if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) {
    return new WebAuthnClientError('Security key verification was cancelled or timed out.', 'CANCELLED');
  }
  return new WebAuthnClientError(e instanceof Error ? e.message : 'Security key error');
}

/**
 * Run a step-up ceremony for `action`. On success the server sets the
 * httpOnly step-up cookie that privileged endpoints and actions check.
 */
export async function performStepUp(action: StepUpAction): Promise<void> {
  assertSupported();
  const optsRes = await fetch(`/api/admin/step-up?action=${encodeURIComponent(action)}`, {
    credentials: 'same-origin',
  });
  if (!optsRes.ok) throw await readError(optsRes, 'Could not start step-up verification');
  const opts = (await optsRes.json()) as {
    challenge: string;
    rpId: string;
    timeout: number;
    userVerification: UserVerificationRequirement;
    allowCredentials: { type: 'public-key'; id: string }[];
  };

  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        challenge: utf8(opts.challenge),
        rpId: opts.rpId,
        timeout: opts.timeout,
        userVerification: opts.userVerification,
        allowCredentials: opts.allowCredentials.map((c) => ({ type: c.type, id: fromB64url(c.id) })),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw cancelled(e);
  }
  if (!cred) throw new WebAuthnClientError('No security key response', 'CANCELLED');
  const response = cred.response as AuthenticatorAssertionResponse;

  const verifyRes = await fetch('/api/admin/step-up', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action,
      credentialId: toB64url(cred.rawId),
      clientDataJSON: toB64url(response.clientDataJSON),
      authenticatorData: toB64url(response.authenticatorData),
      signature: toB64url(response.signature),
    }),
  });
  if (!verifyRes.ok) throw await readError(verifyRes, 'Step-up verification failed');
}

/** Register a new security key for the signed-in admin. */
export async function registerSecurityKey(label?: string): Promise<void> {
  assertSupported();
  let optsRes = await fetch('/api/admin/webauthn/register', { credentials: 'same-origin' });
  if (optsRes.status === 403) {
    // Additional keys need a step-up with an existing key first.
    const body = (await optsRes.clone().json().catch(() => ({}))) as { code?: string };
    if (body.code === 'STEP_UP_REQUIRED') {
      await performStepUp('CREDENTIAL_REGISTRATION');
      optsRes = await fetch('/api/admin/webauthn/register', { credentials: 'same-origin' });
    }
  }
  if (!optsRes.ok) throw await readError(optsRes, 'Could not start security key registration');
  const opts = (await optsRes.json()) as {
    challenge: string;
    rp: { id: string; name: string };
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: { type: 'public-key'; alg: number }[];
    timeout: number;
    attestation: AttestationConveyancePreference;
    authenticatorSelection: AuthenticatorSelectionCriteria;
    excludeCredentials: { type: 'public-key'; id: string }[];
  };

  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        challenge: utf8(opts.challenge),
        rp: opts.rp,
        user: { ...opts.user, id: fromB64url(opts.user.id) },
        pubKeyCredParams: opts.pubKeyCredParams,
        timeout: opts.timeout,
        attestation: opts.attestation,
        authenticatorSelection: opts.authenticatorSelection,
        excludeCredentials: opts.excludeCredentials.map((c) => ({ type: c.type, id: fromB64url(c.id) })),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw cancelled(e);
  }
  if (!cred) throw new WebAuthnClientError('No security key response', 'CANCELLED');
  const response = cred.response as AuthenticatorAttestationResponse;
  const publicKey = response.getPublicKey?.();
  if (!publicKey || typeof response.getAuthenticatorData !== 'function') {
    throw new WebAuthnClientError('This browser cannot export the security key public key.', 'UNSUPPORTED');
  }

  const res = await fetch('/api/admin/webauthn/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      credentialId: toB64url(cred.rawId),
      clientDataJSON: toB64url(response.clientDataJSON),
      authenticatorData: toB64url(response.getAuthenticatorData()),
      publicKey: toB64url(publicKey),
      publicKeyAlgorithm: response.getPublicKeyAlgorithm(),
      label,
    }),
  });
  if (!res.ok) throw await readError(res, 'Security key registration failed');
}

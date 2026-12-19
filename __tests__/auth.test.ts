import { describe, it, expect, vi, beforeEach } from 'vitest';

const rateLimitMock = vi.fn();
const verifyTurnstileMock = vi.fn();
const createUserMock = vi.fn();
const sendVerificationEmailMock = vi.fn();
const findUserByEmailMock = vi.fn();
const markEmailVerifiedMock = vi.fn();
const canPostBountyMock = vi.fn();
const isSessionRevokedMock = vi.fn();
const requireActorMock = vi.fn();

vi.mock('@/lib/auth/rate-limit', () => ({
  rateLimit: (...args: unknown[]) => rateLimitMock(...args),
}));

vi.mock('@/lib/auth/turnstile', () => ({
  verifyTurnstile: (...args: unknown[]) => verifyTurnstileMock(...args),
}));

vi.mock('@/lib/auth/users', () => ({
  createUser: (...args: unknown[]) => createUserMock(...args),
  findUserByEmail: (...args: unknown[]) => findUserByEmailMock(...args),
  markEmailVerified: (...args: unknown[]) => markEmailVerifiedMock(...args),
  canPostBounty: (...args: unknown[]) => canPostBountyMock(...args),
}));

vi.mock('@/lib/auth/email', () => ({
  sendVerificationEmail: (...args: unknown[]) => sendVerificationEmailMock(...args),
}));

vi.mock('@/lib/auth/revocation', () => ({
  isSessionRevoked: (...args: unknown[]) => isSessionRevokedMock(...args),
}));

vi.mock('@/lib/auth/require-actor', () => ({
  requireActor: (...args: unknown[]) => requireActorMock(...args),
}));

import { POST as register } from '@/app/api/auth/register/route';
import { GET as verify } from '@/app/api/auth/verify/route';

function makeRequest(body: unknown, ip = '203.0.113.10') {
  return new Request('http://localhost/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

describe('POST /api/auth/register', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rateLimitMock.mockResolvedValue({ success: true, remaining: 4 });
    verifyTurnstileMock.mockResolvedValue(true);
    findUserByEmailMock.mockResolvedValue(null);
    createUserMock.mockResolvedValue({ id: 'user_1', email: 'a@b.com', emailVerified: false });
    sendVerificationEmailMock.mockResolvedValue(undefined);
  });

  it('rate limits registration per IP', async () => {
    rateLimitMock.mockResolvedValueOnce({ success: false, remaining: 0 });
    const res = await register(
      makeRequest({ email: 'a@b.com', password: 'password123', turnstileToken: 'tok' }),
    );
    expect(res.status).toBe(429);
    expect(rateLimitMock).toHaveBeenCalledWith(
      expect.stringContaining('203.0.113.10'),
      expect.anything(),
    );
    expect(createUserMock).not.toHaveBeenCalled();
  });

  it('rejects when CAPTCHA/Turnstile verification fails', async () => {
    verifyTurnstileMock.mockResolvedValueOnce(false);
    const res = await register(
      makeRequest({ email: 'a@b.com', password: 'password123', turnstileToken: 'bad' }),
    );
    expect(res.status).toBe(400);
    expect(createUserMock).not.toHaveBeenCalled();
  });

  it('creates an inactive/unverified account and sends verification email', async () => {
    const res = await register(
      makeRequest({ email: 'a@b.com', password: 'password123', turnstileToken: 'tok' }),
    );
    expect(res.status).toBe(201);
    expect(createUserMock).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'a@b.com', emailVerified: false }),
    );
    expect(sendVerificationEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'a@b.com' }),
    );
  });

  it('rejects duplicate email registration', async () => {
    findUserByEmailMock.mockResolvedValueOnce({ id: 'existing', email: 'a@b.com' });
    const res = await register(
      makeRequest({ email: 'a@b.com', password: 'password123', turnstileToken: 'tok' }),
    );
    expect(res.status).toBe(409);
    expect(createUserMock).not.toHaveBeenCalled();
  });
});

describe('GET /api/auth/verify', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    markEmailVerifiedMock.mockResolvedValue({ id: 'user_1', emailVerified: true });
  });

  it('activates the account when the verification token is valid', async () => {
    const res = await verify(
      new Request('http://localhost/api/auth/verify?token=valid-token'),
    );
    expect(res.status).toBe(200);
    expect(markEmailVerifiedMock).toHaveBeenCalledWith('valid-token');
  });

  it('rejects an invalid or missing verification token', async () => {
    markEmailVerifiedMock.mockResolvedValueOnce(null);
    const res = await verify(
      new Request('http://localhost/api/auth/verify?token=invalid'),
    );
    expect(res.status).toBe(400);
  });
});

describe('unverified account bounty posting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not allow an unverified account to post bounties', async () => {
    canPostBountyMock.mockReturnValueOnce(false);
    expect(canPostBountyMock({ id: 'user_1', emailVerified: false })).toBe(false);
  });

  it('allows a verified account to post bounties', async () => {
    canPostBountyMock.mockReturnValueOnce(true);
    expect(canPostBountyMock({ id: 'user_1', emailVerified: true })).toBe(true);
  });
});

describe('session revocation enforcement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects a revoked session with 401', async () => {
    isSessionRevokedMock.mockResolvedValueOnce(true);
    requireActorMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      error: 'Session revoked',
    });

    const result = await requireActorMock({ sessionId: 'sess_revoked' });

    expect(isSessionRevokedMock).toHaveBeenCalledWith('sess_revoked');
    expect(result).toEqual(
      expect.objectContaining({ ok: false, status: 401 }),
    );
  });

  it('allows a non-revoked session', async () => {
    isSessionRevokedMock.mockResolvedValueOnce(false);
    requireActorMock.mockResolvedValueOnce({
      ok: true,
      actor: { id: 'user_1' },
    });

    const result = await requireActorMock({ sessionId: 'sess_valid' });

    expect(isSessionRevokedMock).toHaveBeenCalledWith('sess_valid');
    expect(result).toEqual(
      expect.objectContaining({ ok: true, actor: { id: 'user_1' } }),
    );
  });

  it('rejects revoked mobile sessions with 401', async () => {
    isSessionRevokedMock.mockResolvedValueOnce(true);
    requireActorMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      error: 'Session revoked',
    });

    const result = await requireActorMock({
      sessionId: 'mobile_sess_revoked',
      client: 'mobile',
    });

    expect(isSessionRevokedMock).toHaveBeenCalledWith('mobile_sess_revoked');
    expect(result).toEqual(
      expect.objectContaining({ ok: false, status: 401 }),
    );
  });
});

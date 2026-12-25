import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const revokedToken = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
  delete: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ prisma: { revokedToken } }));
import { promises as fs } from 'fs';
import path from 'path';
import {
  generateKeys,
  loadPrivateKey,
  loadPublicKey,
  getKeyId,
  exportJWK,
} from '@/lib/auth/keys';

describe('RSA Keys', () => {
  const KEYS_DIR = path.join(process.cwd(), '.auth-keys-test');

  beforeAll(async () => {
    // Create test keys directory
    await fs.mkdir(KEYS_DIR, { recursive: true });
    
    // Override the keys path for testing
    (globalThis as any).AUTH_KEYS_DIR = KEYS_DIR;
  });

  afterAll(async () => {
    // Clean up test keys
    await fs.rm(KEYS_DIR, { recursive: true, force: true });
  });

  it('generates valid RSA key pair', async () => {
    await generateKeys();

    const privateKey = loadPrivateKey();
    const publicKey = loadPublicKey();

    expect(privateKey).toBeDefined();
    expect(publicKey).toBeDefined();
  });

  it('exports valid JWK', () => {
    const jwk = exportJWK();

    expect(jwk).toBeDefined();
    expect(jwk.kty).toBe('RSA');
    expect(jwk.use).toBe('sig');
    expect(jwk.n).toBeDefined();
    expect(jwk.e).toBeDefined();
    expect(jwk.kid).toBeDefined();
  });

  it('generates consistent key ID', () => {
    const kid1 = getKeyId();
    const kid2 = getKeyId();

    expect(kid1).toBe(kid2);
    expect(kid1.length).toBe(16);
  });

  it('exports JWK with consistent key ID', () => {
    const jwk = exportJWK();
    const kid = getKeyId();

    expect(jwk.kid).toBe(kid);
  });
});

describe('Revocation', () => {
  it('revokeToken upserts the jti with its expiry and is then reported revoked without a DB read', async () => {
    const { revokeToken, isTokenRevoked } = await import('@/lib/auth/revocation');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    await revokeToken('jti-revoked', exp);
    expect(revokedToken.upsert).toHaveBeenCalledWith({
      where: { jti: 'jti-revoked' },
      update: { exp: new Date(exp * 1000) },
      create: { jti: 'jti-revoked', exp: new Date(exp * 1000) },
    });
    await expect(isTokenRevoked('jti-revoked')).resolves.toBe(true);
    expect(revokedToken.findUnique).not.toHaveBeenCalled();
  });

  it('isTokenRevoked checks the database and ignores expired revocations', async () => {
    const { isTokenRevoked } = await import('@/lib/auth/revocation');
    revokedToken.findUnique.mockResolvedValueOnce(null);
    await expect(isTokenRevoked('jti-unknown')).resolves.toBe(false);

    revokedToken.findUnique.mockResolvedValueOnce({ jti: 'jti-old', exp: new Date(Date.now() - 1000) });
    await expect(isTokenRevoked('jti-old')).resolves.toBe(false);
    expect(revokedToken.delete).toHaveBeenCalledWith({ where: { jti: 'jti-old' } });

    revokedToken.findUnique.mockResolvedValueOnce({ jti: 'jti-live', exp: new Date(Date.now() + 60_000) });
    await expect(isTokenRevoked('jti-live')).resolves.toBe(true);
  });
});

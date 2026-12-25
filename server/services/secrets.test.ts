/**
 * Secrets Service Tests
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const kms = vi.hoisted(() => ({
  getSecret: vi.fn(),
  invalidateSecret: vi.fn(),
  invalidateAllSecrets: vi.fn(),
}));
vi.mock('./kms', () => kms);

import {
  getSecretValue,
  isSecretConfigured,
  invalidateSecret,
  getJwtSecret,
  getEncryptionKey,
  getStripeSecretKey,
  getStellarAdminSecret,
  getSmtpConfig,
  getAwsCredentials,
  validateAllSecrets,
} from './secrets';

describe('Secrets Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getSecretValue', () => {
    it('retrieves the secret from the KMS provider', async () => {
      kms.getSecret.mockResolvedValue('secret-value');
      await expect(getSecretValue('JWT_SECRET')).resolves.toBe('secret-value');
      expect(kms.getSecret).toHaveBeenCalledWith('JWT_SECRET');
    });

    it('wraps provider errors with the secret name only', async () => {
      kms.getSecret.mockRejectedValue(new Error('Not found'));
      await expect(getSecretValue('JWT_SECRET')).rejects.toThrow('Failed to retrieve secret "JWT_SECRET"');
    });

    it('looks every secret up under its own name (no aliasing onto other secrets)', async () => {
      kms.getSecret.mockResolvedValue('x');
      await getSecretValue('RESEND_API_KEY');
      await getSecretValue('AWS_ACCESS_KEY_ID');
      await getSecretValue('SMTP_PASSWORD');
      expect(kms.getSecret.mock.calls.map((c) => c[0])).toEqual([
        'RESEND_API_KEY',
        'AWS_ACCESS_KEY_ID',
        'SMTP_PASSWORD',
      ]);
    });
  });

  describe('isSecretConfigured', () => {
    it('is true for a non-empty secret', async () => {
      kms.getSecret.mockResolvedValue('configured-secret');
      await expect(isSecretConfigured('JWT_SECRET')).resolves.toBe(true);
    });

    it('is false for a blank secret', async () => {
      kms.getSecret.mockResolvedValue('   ');
      await expect(isSecretConfigured('JWT_SECRET')).resolves.toBe(false);
    });

    it('is false for a missing secret', async () => {
      kms.getSecret.mockRejectedValue(new Error('Not found'));
      await expect(isSecretConfigured('JWT_SECRET')).resolves.toBe(false);
    });
  });

  it('invalidateSecret clears the KMS cache entry', () => {
    invalidateSecret('JWT_SECRET');
    expect(kms.invalidateSecret).toHaveBeenCalledWith('JWT_SECRET');
  });

  describe('wrappers', () => {
    it.each([
      [getJwtSecret, 'JWT_SECRET'],
      [getEncryptionKey, 'ENCRYPTION_KEY'],
      [getStripeSecretKey, 'STRIPE_SECRET_KEY'],
      [getStellarAdminSecret, 'STELLAR_ADMIN_SECRET'],
    ] as const)('%o reads %s', async (fn, name) => {
      kms.getSecret.mockImplementation(async (n: string) => `value-of-${n}`);
      await expect(fn()).resolves.toBe(`value-of-${name}`);
    });

    it('getSmtpConfig and getAwsCredentials never receive the Stellar admin key', async () => {
      kms.getSecret.mockImplementation(async (n: string) => `value-of-${n}`);
      expect(await getSmtpConfig()).toEqual({
        host: 'value-of-SMTP_HOST',
        user: 'value-of-SMTP_USER',
        password: 'value-of-SMTP_PASSWORD',
      });
      const aws = await getAwsCredentials();
      expect(aws.accessKeyId).toBe('value-of-AWS_ACCESS_KEY_ID');
      expect(aws.secretAccessKey).toBe('value-of-AWS_SECRET_ACCESS_KEY');
    });
  });

  describe('validateAllSecrets', () => {
    it('passes when all secrets are configured', async () => {
      kms.getSecret.mockResolvedValue('secret-value');
      await expect(validateAllSecrets(['JWT_SECRET', 'NEXTAUTH_SECRET'])).resolves.toBeUndefined();
    });

    it('fails when secrets are missing', async () => {
      kms.getSecret.mockRejectedValue(new Error('Not found'));
      await expect(validateAllSecrets(['JWT_SECRET', 'NEXTAUTH_SECRET'])).rejects.toThrow(
        'Missing required secrets: JWT_SECRET, NEXTAUTH_SECRET',
      );
    });

    it('fails when secrets are empty', async () => {
      kms.getSecret.mockResolvedValue('');
      await expect(validateAllSecrets(['JWT_SECRET'])).rejects.toThrow('Missing required secrets');
    });
  });
});

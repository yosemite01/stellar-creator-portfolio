import { describe, it, expect, vi } from 'vitest';

vi.mock('@/server/services/kms', () => ({
  getSecret: vi.fn(async () => 'a'.repeat(64)),
}));

import {
  decryptFieldWithEnvelope,
  encryptFieldWithEnvelope,
} from '@/lib/kyc-envelope-encryption';

describe('KYC envelope encryption', () => {
  it('round-trips a field', async () => {
    const packed = await encryptFieldWithEnvelope('Jane Doe', 'user-1', 'fullName');
    expect(packed.split(':')).toHaveLength(6);
    await expect(decryptFieldWithEnvelope(packed, 'user-1', 'fullName')).resolves.toBe('Jane Doe');
  });

  it('rejects a field bound to another user or field (AAD)', async () => {
    const packed = await encryptFieldWithEnvelope('Jane Doe', 'user-1', 'fullName');
    await expect(decryptFieldWithEnvelope(packed, 'user-2', 'fullName')).rejects.toThrow();
    await expect(decryptFieldWithEnvelope(packed, 'user-1', 'dob')).rejects.toThrow();
  });

  it('rejects a tampered ciphertext', async () => {
    const parts = (await encryptFieldWithEnvelope('Jane Doe', 'user-1', 'fullName')).split(':');
    const ct = Buffer.from(parts[5], 'base64');
    ct[0] ^= 0xff;
    parts[5] = ct.toString('base64');
    await expect(decryptFieldWithEnvelope(parts.join(':'), 'user-1', 'fullName')).rejects.toThrow();
  });
});

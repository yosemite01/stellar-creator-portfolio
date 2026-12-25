/**
 * The mobile client must read and write the web app's message format
 * (hooks/useMessages.ts): AES-256-GCM, PBKDF2-SHA256 key, 100k iterations,
 * salt "stellar-<threadId>". Cross-checked against Node's WebCrypto, which is
 * what the browser uses.
 */
import { webcrypto } from 'crypto';

jest.mock('expo-crypto', () => ({
  getRandomBytes: (n: number) => new Uint8Array(require('crypto').randomBytes(n)),
}));

import { decryptText, deriveKey, encryptText } from '../messageCrypto';

const subtle = webcrypto.subtle;
const enc = new TextEncoder();

async function webKey(passphrase: string, threadId: string) {
  const base = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode(`stellar-${threadId}`), iterations: 100_000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const b64 = (buf: ArrayBuffer | Uint8Array) => Buffer.from(buf as ArrayBuffer).toString('base64');

describe('messageCrypto', () => {
  it('round-trips a message', () => {
    const key = deriveKey('user-1', 'general');
    const { ciphertext, iv } = encryptText('hello, world', key);
    expect(decryptText(ciphertext, iv, key)).toBe('hello, world');
  });

  it('returns null for the wrong key', () => {
    const { ciphertext, iv } = encryptText('secret', deriveKey('user-1', 'general'));
    expect(decryptText(ciphertext, iv, deriveKey('user-2', 'general'))).toBeNull();
  });

  it('decrypts what the web client encrypts', async () => {
    const key = await webKey('user-1', 'thread-9');
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const sealed = await subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode('from the web'));
    expect(decryptText(b64(sealed), b64(iv), deriveKey('user-1', 'thread-9'))).toBe('from the web');
  });

  it('produces messages the web client can decrypt', async () => {
    const { ciphertext, iv } = encryptText('from mobile', deriveKey('user-1', 'thread-9'));
    const key = await webKey('user-1', 'thread-9');
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: Buffer.from(iv, 'base64') },
      key,
      Buffer.from(ciphertext, 'base64'),
    );
    expect(new TextDecoder().decode(plain)).toBe('from mobile');
  });
});

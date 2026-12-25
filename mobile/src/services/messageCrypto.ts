/**
 * Message encryption, wire-compatible with the web app (hooks/useMessages.ts):
 * AES-256-GCM, key = PBKDF2-SHA256(passphrase, "stellar-<threadId>", 100 000).
 * The web app uses the sender's user id as the passphrase unless the user
 * sets one, so a receiver can decrypt with the message's `senderId`.
 *
 * Pure JS (@noble) because React Native has no WebCrypto `subtle`; random
 * IVs come from the platform CSPRNG via expo-crypto.
 */
import { gcm } from '@noble/ciphers/aes';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { getRandomBytes } from 'expo-crypto';

const ITERATIONS = 100_000;
const IV_BYTES = 12;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

// PBKDF2 at 100k iterations is slow in JS; derive each (passphrase, thread) once.
const keyCache = new Map<string, Uint8Array>();

export function deriveKey(passphrase: string, threadId: string): Uint8Array {
  const cacheKey = `${threadId}\u0000${passphrase}`;
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;
  const key = pbkdf2(sha256, encoder.encode(passphrase), encoder.encode(`stellar-${threadId}`), {
    c: ITERATIONS,
    dkLen: 32,
  });
  keyCache.set(cacheKey, key);
  return key;
}

export function encryptText(plaintext: string, key: Uint8Array): { ciphertext: string; iv: string } {
  const iv = getRandomBytes(IV_BYTES);
  const sealed = gcm(key, iv).encrypt(encoder.encode(plaintext));
  return { ciphertext: toBase64(sealed), iv: toBase64(iv) };
}

/** Returns the plaintext, or `null` if the key is wrong or the data was tampered with. */
export function decryptText(ciphertext: string, iv: string, key: Uint8Array): string | null {
  try {
    return decoder.decode(gcm(key, fromBase64(iv)).decrypt(fromBase64(ciphertext)));
  } catch {
    return null;
  }
}

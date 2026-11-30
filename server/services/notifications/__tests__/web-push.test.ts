import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import {
  encryptPayload,
  generateVapidKeys,
  isAllowedEndpoint,
  vapidAuthorization,
  sendWebPush,
} from '../web-push';

/** Receiver side of RFC 8291, as a browser would run it. */
function decrypt(body: Buffer, ua: crypto.ECDH, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);
  const shared = ua.computeSecret(asPublic);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, auth, info, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([d.update(ciphertext.subarray(0, ciphertext.length - 16)), d.final()]);
  expect(plain[plain.length - 1]).toBe(2); // last-record delimiter
  return plain.subarray(0, plain.length - 1).toString();
}

function browser() {
  const ua = crypto.createECDH('prime256v1');
  ua.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ua, auth, sub: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
}

describe('web push', () => {
  it('encrypts payloads the subscriber can decrypt', () => {
    const { ua, auth, sub } = browser();
    const body = encryptPayload(sub, Buffer.from('{"title":"hi"}'));
    expect(body.readUInt32BE(16)).toBe(4096);
    expect(decrypt(body, ua, auth)).toBe('{"title":"hi"}');
  });

  it('rejects malformed subscription keys', () => {
    expect(() => encryptPayload({ p256dh: 'AAAA', auth: 'AAAA' }, Buffer.from('x'))).toThrow();
  });

  it('signs a VAPID JWT for the endpoint origin', () => {
    const keys = generateVapidKeys();
    const header = vapidAuthorization('https://push.example.com/a/b', { ...keys, subject: 'mailto:x@y.z' });
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    expect(m[4]).toBe(keys.publicKey);
    const claims = JSON.parse(Buffer.from(m[2], 'base64url').toString());
    expect(claims).toMatchObject({ aud: 'https://push.example.com', sub: 'mailto:x@y.z' });
    const pub = Buffer.from(keys.publicKey, 'base64url');
    const key = crypto.createPublicKey({
      key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') },
      format: 'jwk',
    });
    const ok = crypto.verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url'));
    expect(ok).toBe(true);
  });

  it('refuses non-https and internal endpoints', async () => {
    expect(isAllowedEndpoint('https://fcm.googleapis.com/fcm/send/x')).toBe(true);
    for (const e of ['http://push.example.com', 'https://localhost/x', 'https://169.254.169.254/x', 'https://[::1]/x', 'nope']) {
      expect(isAllowedEndpoint(e)).toBe(false);
    }
    const { sub } = browser();
    const res = await sendWebPush({ endpoint: 'https://10.0.0.1/x', ...sub }, {}, { ...generateVapidKeys(), subject: 'mailto:a@b.c' });
    expect(res).toMatchObject({ status: null, error: 'Endpoint not allowed' });
  });
});

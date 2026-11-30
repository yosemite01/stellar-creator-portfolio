/**
 * Minimal Web Push sender on node:crypto (no extra dependency).
 *
 *  - Payload encryption: RFC 8291 (Message Encryption for Web Push) with the
 *    RFC 8188 "aes128gcm" content coding, single record.
 *  - Authentication: RFC 8292 VAPID, an ES256 JWT signed with the server key.
 *
 * Configuration (all base64url):
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY  uncompressed P-256 point (65 bytes)
 *   VAPID_PRIVATE_KEY             private scalar d (32 bytes)
 *   VAPID_SUBJECT                 "mailto:..." or "https://..." contact
 */
import crypto from 'crypto';

export interface WebPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface WebPushResult {
  endpoint: string;
  status: number | null;
  error?: string;
}

const b64u = {
  encode: (buf: Buffer | Uint8Array) => Buffer.from(buf).toString('base64url'),
  decode: (s: string) => Buffer.from(s, 'base64url'),
};

export function getVapidConfig(env: NodeJS.ProcessEnv = process.env): VapidConfig | null {
  const publicKey = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  const subject = env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

/** Generate a VAPID key pair (for scripts and tests). */
export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u.encode(ecdh.getPublicKey()), privateKey: b64u.encode(ecdh.getPrivateKey()) };
}

function privateKeyObject(publicKey: Buffer, privateKey: Buffer) {
  return crypto.createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: b64u.encode(publicKey.subarray(1, 33)),
      y: b64u.encode(publicKey.subarray(33, 65)),
      d: b64u.encode(privateKey),
    },
    format: 'jwk',
  });
}

/** `Authorization` header value for one push service origin (RFC 8292). */
export function vapidAuthorization(endpoint: string, vapid: VapidConfig, now = Date.now()): string {
  const audience = new URL(endpoint).origin;
  const header = b64u.encode(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u.encode(
    Buffer.from(
      JSON.stringify({ aud: audience, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapid.subject }),
    ),
  );
  const unsigned = `${header}.${claims}`;
  const key = privateKeyObject(b64u.decode(vapid.publicKey), b64u.decode(vapid.privateKey));
  const signature = crypto.sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${unsigned}.${b64u.encode(signature)}, k=${vapid.publicKey}`;
}

function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));
}

/**
 * Encrypt `payload` for a subscription (RFC 8291 / aes128gcm). The salt and
 * sender key pair can be injected for deterministic tests.
 */
export function encryptPayload(
  sub: Pick<WebPushSubscription, 'p256dh' | 'auth'>,
  payload: Buffer,
  opts: { salt?: Buffer; senderKeys?: crypto.ECDH } = {},
): Buffer {
  const uaPublic = b64u.decode(sub.p256dh);
  const authSecret = b64u.decode(sub.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) throw new Error('Invalid p256dh key');
  if (authSecret.length < 16) throw new Error('Invalid auth secret');

  const sender = opts.senderKeys ?? crypto.createECDH('prime256v1');
  if (!opts.senderKeys) sender.generateKeys();
  const asPublic = sender.getPublicKey();
  const shared = sender.computeSecret(uaPublic);
  const salt = opts.salt ?? crypto.randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, shared, keyInfo, 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);

  // Single record: payload followed by the 0x02 "last record" delimiter.
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** Only https endpoints on public hosts are contacted (no SSRF via subscriptions). */
export function isAllowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname;
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (/^(\d+\.){3}\d+$/.test(host) || host.includes(':')) return false; // raw IPs
    return true;
  } catch {
    return false;
  }
}

export async function sendWebPush(
  sub: WebPushSubscription,
  payload: Record<string, unknown>,
  vapid: VapidConfig,
  opts: { ttlSeconds?: number; urgency?: 'low' | 'normal' | 'high'; fetchImpl?: typeof fetch } = {},
): Promise<WebPushResult> {
  if (!isAllowedEndpoint(sub.endpoint)) {
    return { endpoint: sub.endpoint, status: null, error: 'Endpoint not allowed' };
  }
  try {
    const body = encryptPayload(sub, Buffer.from(JSON.stringify(payload)));
    const res = await (opts.fetchImpl ?? fetch)(sub.endpoint, {
      method: 'POST',
      headers: {
        Authorization: vapidAuthorization(sub.endpoint, vapid),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(opts.ttlSeconds ?? 86_400),
        Urgency: opts.urgency ?? 'normal',
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(10_000),
    });
    return { endpoint: sub.endpoint, status: res.status };
  } catch (err) {
    return { endpoint: sub.endpoint, status: null, error: (err as Error).message };
  }
}

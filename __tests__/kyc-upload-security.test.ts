import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';

const s3 = vi.hoisted(() => ({
  uploadObject: vi.fn(async () => undefined),
  getObject: vi.fn(async () => ({ body: new Uint8Array([1]), contentType: 'image/png', metadata: {} })),
  deleteObject: vi.fn(async () => undefined),
}));
vi.mock('@/lib/storage/s3', () => s3);
vi.mock('@/lib/storage/upload-validation', () => ({
  inspectUpload: vi.fn(async (bytes: Uint8Array, type: string) =>
    type === 'image/png' ? { ok: true, type, body: bytes } : { ok: false, status: 415, error: 'bad type' },
  ),
}));
vi.mock('@/lib/prisma', () => ({ prisma: { auditLog: { create: vi.fn(async () => ({})) } } }));

import { parseClamdReply, scanWithClamd } from '@/lib/storage/clamd';
import { scanForMalware, storeKycDocument } from '@/lib/storage/upload-security';

/** Fake clamd: records the INSTREAM payload and answers with `reply`. */
function fakeClamd(reply: string) {
  const received: Buffer[] = [];
  const server = net.createServer((socket) => {
    socket.on('data', (d) => {
      received.push(d);
      const all = Buffer.concat(received);
      // Stream ends with a zero-length chunk (4 zero bytes).
      if (all.length >= 14 && all.subarray(all.length - 4).equals(Buffer.alloc(4))) {
        socket.end(`${reply}\0`);
      }
    });
  });
  return new Promise<{ port: number; received: Buffer[]; close: () => void }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      resolve({ port, received, close: () => server.close() });
    });
  });
}

afterEach(() => vi.clearAllMocks());

describe('clamd client', () => {
  it('parses clamd replies', () => {
    expect(parseClamdReply('stream: OK\0')).toEqual({ status: 'clean' });
    expect(parseClamdReply('stream: Eicar-Test-Signature FOUND\0')).toEqual({
      status: 'malware',
      signature: 'Eicar-Test-Signature',
    });
    expect(parseClamdReply('INSTREAM size limit exceeded. ERROR\0').status).toBe('error');
  });

  it('streams the payload with INSTREAM framing and returns the verdict', async () => {
    const clamd = await fakeClamd('stream: Eicar-Test-Signature FOUND');
    try {
      const verdict = await scanWithClamd(new TextEncoder().encode('hello'), { host: '127.0.0.1', port: clamd.port });
      expect(verdict).toEqual({ status: 'malware', signature: 'Eicar-Test-Signature' });
      const sent = Buffer.concat(clamd.received);
      expect(sent.subarray(0, 10).toString()).toBe('zINSTREAM\0');
      expect(sent.readUInt32BE(10)).toBe(5);
      expect(sent.subarray(14, 19).toString()).toBe('hello');
    } finally {
      clamd.close();
    }
  });

  it('reports an error when clamd is unreachable', async () => {
    const verdict = await scanWithClamd(new Uint8Array([1]), { host: '127.0.0.1', port: 1, timeoutMs: 2000 });
    expect(verdict.status).toBe('error');
  });
});

describe('scanForMalware', () => {
  it('fails closed in production without CLAMD_HOST', async () => {
    const result = await scanForMalware(new Uint8Array([1]), { NODE_ENV: 'production' });
    expect(result.status).toBe('error');
  });

  it('skips the scan outside production without CLAMD_HOST', async () => {
    const result = await scanForMalware(new Uint8Array([1]), { NODE_ENV: 'development' });
    expect(result.status).toBe('clean');
    expect(result.scanner).toMatch(/skipped/);
  });

  it('uses clamd when CLAMD_HOST is set', async () => {
    const clamd = await fakeClamd('stream: OK');
    try {
      const result = await scanForMalware(new Uint8Array([1, 2, 3]), {
        NODE_ENV: 'production',
        CLAMD_HOST: '127.0.0.1',
        CLAMD_PORT: String(clamd.port),
      });
      expect(result).toMatchObject({ status: 'clean', scanner: 'clamd' });
    } finally {
      clamd.close();
    }
  });
});

describe('storeKycDocument', () => {
  const base = {
    userId: 'user-1',
    bytes: new Uint8Array([137, 80, 78, 71]),
    clientIp: '1.2.3.4',
    userAgent: 'vitest',
    expiresAt: new Date('2030-01-01T00:00:00Z'),
  };

  it('rejects content that fails inspection without storing it', async () => {
    const result = await storeKycDocument({ ...base, contentType: 'application/pdf' });
    expect(result).toEqual({ ok: false, status: 415, error: 'bad type' });
    expect(s3.uploadObject).not.toHaveBeenCalled();
  });

  it('quarantines, promotes and clears the quarantine copy', async () => {
    const result = await storeKycDocument({ ...base, contentType: 'image/png' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.key).toMatch(/^kyc\/documents\/user-1\/[^/]+\/document\.png$/);
    const keys = s3.uploadObject.mock.calls.map((c) => (c as unknown as [{ key: string }])[0].key);
    expect(keys[0]).toMatch(/^kyc\/quarantine\/user-1\//);
    expect(keys[1]).toBe(result.key);
    expect(s3.deleteObject).toHaveBeenCalledWith(keys[0]);
  });
});

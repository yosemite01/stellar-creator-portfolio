/**
 * Minimal clamd client (INSTREAM over TCP).
 *
 * Protocol: send `zINSTREAM\0`, then the payload as chunks each prefixed with
 * a 4-byte big-endian length, then a zero-length chunk. clamd replies with
 * `stream: OK`, `stream: <Signature> FOUND` or `... ERROR`, NUL-terminated.
 *
 * Configure with CLAMD_HOST (required to scan), CLAMD_PORT (default 3310)
 * and CLAMD_TIMEOUT_MS (default 30000).
 */
import net from 'node:net';

export type ClamdVerdict =
  | { status: 'clean' }
  | { status: 'malware'; signature: string }
  | { status: 'error'; details: string };

const CHUNK_SIZE = 64 * 1024;

export interface ClamdOptions {
  host: string;
  port?: number;
  timeoutMs?: number;
}

export function clamdOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): ClamdOptions | null {
  const host = env.CLAMD_HOST?.trim();
  if (!host) return null;
  return {
    host,
    port: env.CLAMD_PORT ? parseInt(env.CLAMD_PORT, 10) : 3310,
    timeoutMs: env.CLAMD_TIMEOUT_MS ? parseInt(env.CLAMD_TIMEOUT_MS, 10) : 30_000,
  };
}

/** Parse a clamd INSTREAM reply into a verdict. */
export function parseClamdReply(reply: string): ClamdVerdict {
  const text = reply.replace(/\0/g, '').trim();
  if (/^stream: OK$/.test(text)) return { status: 'clean' };
  const found = /^stream: (.+) FOUND$/.exec(text);
  if (found) return { status: 'malware', signature: found[1] };
  return { status: 'error', details: text || 'empty reply from clamd' };
}

export function scanWithClamd(bytes: Uint8Array, opts: ClamdOptions): Promise<ClamdVerdict> {
  const { host, port = 3310, timeoutMs = 30_000 } = opts;
  return new Promise((resolve) => {
    let settled = false;
    const chunks: Buffer[] = [];
    const done = (verdict: ClamdVerdict) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(verdict);
    };

    const socket = net.createConnection({ host, port }, () => {
      socket.write('zINSTREAM\0');
      for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_SIZE) {
        const chunk = bytes.subarray(offset, Math.min(offset + CHUNK_SIZE, bytes.byteLength));
        const size = Buffer.alloc(4);
        size.writeUInt32BE(chunk.byteLength, 0);
        socket.write(size);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4)); // zero-length chunk ends the stream
    });

    socket.setTimeout(timeoutMs, () => done({ status: 'error', details: 'clamd timed out' }));
    socket.on('data', (data: Buffer) => {
      chunks.push(data);
      if (data.includes(0)) done(parseClamdReply(Buffer.concat(chunks).toString('utf8')));
    });
    socket.on('end', () => done(parseClamdReply(Buffer.concat(chunks).toString('utf8'))));
    socket.on('error', (err) => done({ status: 'error', details: `clamd unreachable: ${err.message}` }));
  });
}

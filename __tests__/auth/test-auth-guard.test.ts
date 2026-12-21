import { describe, it, expect, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { isTestAuthEnabled, isTestApiPath } from '@/lib/auth/test-auth-guard';

describe('isTestAuthEnabled (#1912)', () => {
  it('is disabled in production even with the flag', () => {
    expect(isTestAuthEnabled({ NODE_ENV: 'production', E2E_TEST_AUTH: '1' } as NodeJS.ProcessEnv)).toBe(false);
  });
  it('is disabled in development without the explicit flag', () => {
    expect(isTestAuthEnabled({ NODE_ENV: 'development' } as NodeJS.ProcessEnv)).toBe(false);
  });
  it('is enabled in test/development with E2E_TEST_AUTH=1', () => {
    expect(isTestAuthEnabled({ NODE_ENV: 'test', E2E_TEST_AUTH: '1' } as NodeJS.ProcessEnv)).toBe(true);
    expect(isTestAuthEnabled({ NODE_ENV: 'development', E2E_TEST_AUTH: '1' } as NodeJS.ProcessEnv)).toBe(true);
  });
  it('matches only /api/test paths', () => {
    expect(isTestApiPath('/api/test/auth')).toBe(true);
    expect(isTestApiPath('/api/testing')).toBe(false);
  });
});

describe('/api/test/auth route', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('returns 404 in production mode', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('E2E_TEST_AUTH', '1');
    const { POST, GET } = await import('@/app/api/test/auth/route');
    const res = await POST(new NextRequest('http://localhost/api/test/auth', { method: 'POST', body: '{"role":"admin"}' }));
    expect(res.status).toBe(404);
    expect((await GET()).status).toBe(404);
  });

  it('returns 404 when the flag is missing', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('E2E_TEST_AUTH', '');
    const { GET } = await import('@/app/api/test/auth/route');
    expect((await GET()).status).toBe(404);
  });
});

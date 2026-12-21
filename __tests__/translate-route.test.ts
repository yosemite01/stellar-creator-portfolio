import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { getServerSession, checkRateLimit } = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  checkRateLimit: vi.fn(),
}));
const svc = vi.hoisted(() => ({ translateText: vi.fn() }));

vi.mock('@/lib/auth/auth', () => ({ getServerSession }));
vi.mock('@/server/api/rate-limit', async (orig) => ({
  ...(await orig<typeof import('@/server/api/rate-limit')>()),
  checkRateLimit,
}));
vi.mock('@/server/services/translation', async (orig) => ({
  ...(await orig<typeof import('@/server/services/translation')>()),
  ...svc,
}));

import { POST } from '@/app/api/translate/route';
import { TranslationError } from '@/server/services/translation';

const post = (body: unknown) =>
  new NextRequest('http://l/api/translate', {
    method: 'POST',
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  getServerSession.mockResolvedValue(null);
  checkRateLimit.mockReturnValue({ allowed: true, remaining: 29, resetAt: 0, retryAfter: 0 });
  svc.translateText.mockResolvedValue({ translatedText: 'Bonjour tout le monde' });
});

describe('POST /api/translate', () => {
  it('translates arbitrary message text through the backend service', async () => {
    const res = await POST(
      post({ text: 'Hello world, this is arbitrary chat text', targetLocale: 'fr' }),
    );

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      translatedText: 'Bonjour tout le monde',
      sourceLocale: 'en',
      targetLocale: 'fr',
    });
    expect(svc.translateText).toHaveBeenCalledWith({
      text: 'Hello world, this is arbitrary chat text',
      sourceLocale: 'en',
      targetLocale: 'fr',
    });
  });

  it('rejects unsupported locales and empty text before calling the backend', async () => {
    expect((await POST(post({ text: 'Hello', targetLocale: 'ja' }))).status).toBe(400);
    expect((await POST(post({ text: '   ', targetLocale: 'es' }))).status).toBe(400);
    expect(svc.translateText).not.toHaveBeenCalled();
  });

  it('maps backend failures to an unavailable response', async () => {
    svc.translateText.mockRejectedValue(new TranslationError(503, 'Translation backend unavailable'));

    const res = await POST(post({ text: 'Hello', targetLocale: 'es' }));

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ error: 'Translation backend unavailable' });
  });

  it('rate limits callers before parsing the body', async () => {
    checkRateLimit.mockReturnValue({ allowed: false, remaining: 0, resetAt: 0, retryAfter: 7 });

    const res = await POST(post({ text: 'Hello', targetLocale: 'es' }));

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('7');
    expect(svc.translateText).not.toHaveBeenCalled();
  });
});

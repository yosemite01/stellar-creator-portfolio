import { afterEach, describe, expect, it, vi } from 'vitest';
import { translateText, TranslationError } from '@/server/services/translation';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('translateText', () => {
  it('posts LibreTranslate-compatible payload and returns the translated text', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ translatedText: 'Hola' }),
    } as Response);
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      translateText({ text: 'Hello', sourceLocale: 'en', targetLocale: 'es' }),
    ).resolves.toEqual({ translatedText: 'Hola' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/translate');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toMatchObject({
      q: 'Hello',
      source: 'en',
      target: 'es',
      format: 'text',
    });
  });

  it('returns the original text without calling the backend for same-locale translation', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      translateText({ text: 'Hello', sourceLocale: 'en', targetLocale: 'en' }),
    ).resolves.toEqual({ translatedText: 'Hello' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps upstream failures to a 502 TranslationError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500 } as Response),
    );

    await expect(
      translateText({ text: 'Hello', sourceLocale: 'en', targetLocale: 'es' }),
    ).rejects.toMatchObject({ name: 'TranslationError', status: 502 });
  });

  it('rejects empty or malformed backend responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) } as Response),
    );

    await expect(
      translateText({ text: 'Hello', sourceLocale: 'en', targetLocale: 'es' }),
    ).rejects.toBeInstanceOf(TranslationError);
  });
});

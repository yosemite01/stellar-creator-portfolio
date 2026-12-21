/**
 * Server-side translation proxy for chat messages.
 *
 * Calls a LibreTranslate-compatible `/translate` endpoint so provider
 * credentials never ship to mobile/web clients. Configure the upstream with
 * TRANSLATION_API_URL (and optionally TRANSLATION_API_KEY) in production.
 */

export const TRANSLATION_LOCALES = ['en', 'es', 'fr', 'de', 'ar'] as const;
export type TranslationLocale = (typeof TRANSLATION_LOCALES)[number];

export interface TranslateTextInput {
  text: string;
  sourceLocale: TranslationLocale;
  targetLocale: TranslationLocale;
}

export interface TranslateTextResult {
  translatedText: string;
}

export class TranslationError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'TranslationError';
  }
}

const DEFAULT_ENDPOINT = 'https://libretranslate.com/translate';
const ENDPOINT = process.env.TRANSLATION_API_URL ?? process.env.LIBRETRANSLATE_URL ?? DEFAULT_ENDPOINT;
const API_KEY = process.env.TRANSLATION_API_KEY ?? process.env.LIBRETRANSLATE_API_KEY ?? '';
const TIMEOUT_MS = Math.max(1000, Number(process.env.TRANSLATION_TIMEOUT_MS ?? 5000) || 5000);

export async function translateText(input: TranslateTextInput): Promise<TranslateTextResult> {
  if (input.targetLocale === input.sourceLocale) {
    return { translatedText: input.text };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: input.text,
        source: input.sourceLocale,
        target: input.targetLocale,
        format: 'text',
        ...(API_KEY ? { api_key: API_KEY } : {}),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new TranslationError(502, `Translation backend failed with status ${response.status}`);
    }

    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const translatedText = payload?.translatedText ?? payload?.translation ?? payload?.text;
    if (typeof translatedText !== 'string' || translatedText.trim().length === 0) {
      throw new TranslationError(502, 'Translation backend returned an empty result');
    }

    return { translatedText };
  } catch (error) {
    if (error instanceof TranslationError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new TranslationError(504, 'Translation backend timed out');
    }
    throw new TranslationError(503, 'Translation backend unavailable');
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * ChatTranslationService — Issue #617
 * Real-time multi-language translation for chat messages.
 *
 * Calls the server-side `/api/translate` proxy through ApiClient so provider
 * credentials stay off the client. Translations are cached per
 * source/target locale and message text.
 */

import type { AppLocale } from '../i18n';
import { apiClient } from './ApiClient';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TranslationResult {
  translatedText: string;
  sourceLocale: AppLocale;
  targetLocale: AppLocale;
  cached: boolean;
}

// ─── Cache ────────────────────────────────────────────────────────────────────

const translationCache = new Map<string, string>();

function cacheKey(text: string, sourceLocale: AppLocale, targetLocale: AppLocale): string {
  return `${sourceLocale}->${targetLocale}:${text}`;
}

// ─── Core translation function ────────────────────────────────────────────────

async function translateText(
  text: string,
  sourceLocale: AppLocale,
  targetLocale: AppLocale,
): Promise<string> {
  const response = await apiClient.translateMessage({
    text,
    sourceLocale,
    targetLocale,
  });
  return response.translatedText;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export const ChatTranslationService = {
  /**
   * Translate a single message text.
   */
  async translate(
    text: string,
    targetLocale: AppLocale,
    sourceLocale: AppLocale = 'en',
  ): Promise<TranslationResult> {
    if (targetLocale === sourceLocale || text.trim().length === 0) {
      return { translatedText: text, sourceLocale, targetLocale, cached: true };
    }

    const key = cacheKey(text, sourceLocale, targetLocale);
    const cached = translationCache.has(key);
    const translatedText = cached
      ? translationCache.get(key)!
      : await translateText(text, sourceLocale, targetLocale);

    if (!cached) {
      translationCache.set(key, translatedText);
    }

    return { translatedText, sourceLocale, targetLocale, cached };
  },

  /**
   * Translate multiple messages in parallel.
   */
  async translateBatch(
    texts: string[],
    targetLocale: AppLocale,
    sourceLocale: AppLocale = 'en',
  ): Promise<TranslationResult[]> {
    return Promise.all(
      texts.map((text) => ChatTranslationService.translate(text, targetLocale, sourceLocale)),
    );
  },

  clearCache(): void {
    translationCache.clear();
  },
};

export default ChatTranslationService;

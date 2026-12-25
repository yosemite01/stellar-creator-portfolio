// @route-auth: session
/**
 * POST /api/translate
 *
 * Server-side proxy for chat translation. Keeps provider credentials and
 * upstream URLs off clients, validates locale/text bounds, and rate limits
 * anonymous callers by IP.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from '@/lib/auth/auth';
import { checkRateLimit } from '@/server/api/rate-limit';
import { TRANSLATION_LOCALES, translateText, TranslationError } from '@/server/services/translation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const localeSchema = z.enum(TRANSLATION_LOCALES);

const translateSchema = z
  .object({
    text: z.string().trim().min(1).max(5000),
    sourceLocale: localeSchema.default('en'),
    targetLocale: localeSchema,
  })
  .strict();

export async function POST(req: NextRequest) {
  const session = await getServerSession().catch(() => null);
  const limited = checkRateLimit(req, { userId: session?.user?.id }, 'chat-translate');
  if (!limited.allowed) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfter) } },
    );
  }

  const parsed = translateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid request body', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const result = await translateText(parsed.data);
    return NextResponse.json({
      translatedText: result.translatedText,
      sourceLocale: parsed.data.sourceLocale,
      targetLocale: parsed.data.targetLocale,
    });
  } catch (error) {
    if (error instanceof TranslationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[translate] unexpected failure:', error);
    return NextResponse.json({ error: 'Translation unavailable' }, { status: 500 });
  }
}

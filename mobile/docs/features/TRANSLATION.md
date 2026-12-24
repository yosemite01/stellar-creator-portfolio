# [Mobile] Real-Time Multi-Language Translation in Chat

## Summary

Implements real-time multi-language translation directly inside the chat interface for both the mobile (React Native/Expo) and web (Next.js) platforms.

Cross-border collaboration requires fluent communication. This feature lets users translate any message inline with a single tap/click, and switch the translation target language dynamically without leaving the conversation.

## Changes

### New files
- `app/api/translate/route.ts` — Validated, rate-limited `POST /api/translate` endpoint that proxies translation requests server-side.
- `server/services/translation.ts` — LibreTranslate-compatible upstream client with timeout and normalized errors.
- `mobile/src/services/ChatTranslationService.ts` — Client service that calls `ApiClient.translateMessage()` and caches translations per source locale, target locale, and message text.
- `mobile/src/hooks/useChatTranslation.ts` — React hook managing per-message translation state (loading, visible, error, cached).

### Modified files
- `mobile/src/services/ApiClient.ts` — Added `translateMessage()` for `POST /api/translate` and a `WEB_API_BASE_URL` for Next.js `/api/*` routes.
- `mobile/src/services/PushNotificationService.ts` — Push-token registration now uses the same web-app origin for `/api/push/register`.
- `mobile/docs/GUIDE.md` and `.env.example` — Documented `EXPO_PUBLIC_WEB_API_URL`.
- `mobile/src/screens/MessagingScreen.tsx` — Inline "Translate / Show original" toggle under each message bubble; locale picker button in the header opens a bottom-sheet modal to switch the translation target language.
- `components/messaging/chat-interface.tsx` — Translate toggle per message in the web chat; locale selector dropdown in the left sidebar with a hint label.
- `mobile/src/i18n/locales/{en,es,fr,de,ar}.ts` — Added `chat.*` translation keys, including `chat.translationUnavailable`.
- `.env.example` — Documented `TRANSLATION_API_URL`, `TRANSLATION_API_KEY`, and `TRANSLATION_TIMEOUT_MS`.

## Implementation Details

### Backend

`POST /api/translate` accepts:

```json
{
  "text": "Hello world",
  "sourceLocale": "en",
  "targetLocale": "es"
}
```

- `text` is trimmed and limited to 5,000 characters.
- `sourceLocale` defaults to `en`; supported locales are `en`, `es`, `fr`, `de`, and `ar`.
- Requests are rate limited by user when signed in, otherwise by client IP.
- The route calls a LibreTranslate-compatible upstream configured by `TRANSLATION_API_URL` (default: `https://libretranslate.com/translate`). `TRANSLATION_API_KEY` is sent only to the upstream service and never exposed to clients.

### Clients

- Mobile calls `/api/translate` through `ApiClient`, using `EXPO_PUBLIC_WEB_API_URL` (or the platform default web origin) so the request reaches the Next.js route rather than the Rust `/api/v1` backend.
- Web calls the same Next.js route directly and caches successful translations in memory.
- Both clients show `Translation unavailable` when the backend or upstream fails; failed translations are not cached, so retrying can succeed after recovery.

### Requirements met

- ✅ Real backend translation — no mock dictionary or simulated latency remains.
- ✅ Per-message caching — mobile caches by source locale + target locale + text; the hook also bounds visible translation state.
- ✅ Failure state — backend errors surface as "Translation unavailable" in both clients.
- ✅ Dynamic locale switching — mobile header picker and web sidebar selector switch target language without leaving the conversation.

## Testing

- `mobile/src/services/__tests__/ChatTranslationService.test.ts` covers arbitrary text, per-locale caching, same-locale/empty short-circuits, and failure propagation.
- `__tests__/translate-route.test.ts` covers request validation, backend proxying, rate limiting, and upstream error mapping.
- `__tests__/translation-service.test.ts` covers the LibreTranslate-compatible request payload and malformed/failed upstream responses.
- Manual: tap the translate control on any message → translated text appears with the target locale label → switch locale → translate again → backend result updates; backend outage shows "Translation unavailable".

closes #617

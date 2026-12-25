# Mobile developer guide

Expo SDK 56 / React Native 0.85 app for Stellar Creator Portfolio. Routing is
file-based with `expo-router` (`package.json` `main` is `expo-router/entry`);
there is no separate react-navigation tree.

## Routes

| Route | File | Screen |
| --- | --- | --- |
| `/` | `app/index.tsx` | Redirects to sign-in or home |
| `/login`, `/register` | `app/(auth)/` | Wallet / account sign-in and sign-up |
| `/home` | `app/(app)/home.tsx` | Home; links to Activity and Profile |
| `/activity` | `app/(app)/activity.tsx` | Activity timeline; events open `/bounty?id=` |
| `/profile` | `app/(app)/profile.tsx` | Own profile |
| `/bounties`, `/bounty?id=` | `app/(app)/bounties.tsx`, `bounty.tsx` | Bounty list and details |
| `/creators`, `/creator`, `/explore` | `app/(app)/` | Creator directory, creator profile, explore |
| `/messages` | `app/(app)/messages.tsx` | End-to-end encrypted messaging (Signal protocol) |
| `/preferences` | `app/(app)/preferences.tsx` | Theme, language, notification preferences |
| `/audio` | `app/(app)/audio.tsx` | Audio playback; `MiniPlayer` persists across `(app)` screens |
| `/biometric-auth` | `app/(app)/biometric-auth.tsx` | Biometric unlock |

The root layout (`app/_layout.tsx`) provides preferences, theme, network/offline
queue and toasts. The `(app)` layout adds the shared header, WatermelonDB sync
status (30 s sync) and the mini player. Home links to every screen above.

Route strings live in `src/constants/routes.ts`; `src/__tests__/routes.test.ts`
fails if a route has no matching file under `app/`.

## Layout

```
app/          expo-router routes
src/screens/  screen components used by the routes
src/components, hooks, services, store (Zustand), context, theme, i18n
src/offline/  network provider, offline queue, conflict resolution
src/database/ WatermelonDB models
src/messaging/ Signal session and key store
utils/        sync scheduler and shared helpers
```

## Setup

```bash
cd mobile
npm install
npm start            # Expo dev server
npm run ios          # or: npm run android
npm test             # jest (jest-expo)
npm run typecheck    # tsc --noEmit
```

There is no web target and no lint script in this package.

Environment (`.env` in `mobile/`):

```env
EXPO_PUBLIC_API_URL=http://localhost:3000       # API base for sync and data
EXPO_PUBLIC_WEB_API_URL=http://localhost:3000   # Next.js /api routes (messages, creators, push, translation)
```

## Builds and releases

`npm run build:development|preview|production` run EAS builds; see
[RELEASE.md](RELEASE.md). Maestro end-to-end flows are in
[guides/E2E_TESTING.md](guides/E2E_TESTING.md).

## Feature notes

- [Preferences](features/PREFERENCES_SYSTEM.md)
- [Chat translation](features/TRANSLATION.md)
- [Messaging layouts](issues/MESSAGING_LAYOUTS_SUMMARY.md)

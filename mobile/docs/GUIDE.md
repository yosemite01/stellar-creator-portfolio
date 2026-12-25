# Tamgora Mobile Application

React Native mobile application for the Tamgora platform, built with Expo.

## Issues Implemented

This implementation addresses the following GitHub issues:

### Issue #563: Interactive Onboarding Walkthrough
**"Design standard distinct comprehensive interactive new user Application walkthroughs visually"**

**Implementation:** `src/components/onboarding/OnboardingWalkthrough.tsx`

Features:
- Multi-step interactive walkthrough with 5 comprehensive steps
- Swipeable carousel with smooth gesture support
- Animated progress indicators with dynamic dot sizing
- Skip functionality for experienced users
- Haptic feedback on all interactions
- Full dark mode support with theme integration
- Optimized rendering with zero frame drops
- Accessible with proper ARIA labels and roles
- Auto-scroll and pagination tracking

**Usage:**
```tsx
import { OnboardingWalkthrough } from './components/onboarding/OnboardingWalkthrough';

<OnboardingWalkthrough 
  onComplete={() => console.log('Onboarding completed')}
  onSkip={() => console.log('Onboarding skipped')}
/>
```

---

### Issue #562: Mobile Form Validation
**"Leverage specific generalized standard localized Mobile form validations identically securely"**

**Implementation:** `src/utils/formValidation.ts` + `src/components/forms/ValidatedInput.tsx`

Features:
- Comprehensive validation rules (email, password, phone, URL, Stellar address, etc.)
- Localized error messages
- Type-safe validation functions
- Secure input sanitization (HTML stripping, XSS prevention)
- Real-time and on-blur validation support
- Custom validation rule composition
- Debounced validation to prevent performance issues
- Form-level validation with error aggregation
- Common validator presets for login, signup, profiles, bounties

**Available Validators:**
- `required` - Required field validation
- `email` - RFC 5322 compliant email validation
- `password` - Strong password requirements
- `phone` - International phone number format
- `url` - Valid URL validation
- `numeric` - Number validation
- `range` - Min/max range validation
- `minLength` / `maxLength` - Length constraints
- `pattern` - Custom regex patterns
- `match` - Value matching (password confirmation)
- `stellarAddress` - Stellar blockchain address validation
- `username` - Alphanumeric username validation

**Usage:**
```tsx
import { ValidatedInput } from './components/forms/ValidatedInput';
import { Validators, Sanitizers, composeValidators } from './utils/formValidation';

<ValidatedInput
  label="Email"
  value={email}
  onChangeText={setEmail}
  validator={composeValidators(
    Validators.required('Email is required'),
    Validators.email()
  )}
  sanitizer={Sanitizers.lowercase}
  validateOnChange
  required
/>
```

---

### Issue #558: Direct Messaging Layout
**"Develop specific distinct interactive Direct Messaging layout architectures"**

**Implementation:** `src/screens/MessagingScreen.tsx`

Features:
- Real-time message display with optimized FlatList rendering
- Distinct message bubbles for sender/receiver with color coding
- Message status indicators (sending, sent, delivered, read, failed)
- Typing indicators with animated dots
- Relative timestamps (just now, 5m ago, 2h ago, etc.)
- Keyboard-aware layout that adjusts to keyboard
- Pull-to-refresh for loading message history
- Message input with character limit (1000 chars)
- Send button with disabled state for empty messages
- Full dark mode support
- Zero frame drops with memoized rendering
- Accessibility labels and roles
- Haptic feedback on send

**Usage:**
```tsx
import { MessagingScreen } from './screens/MessagingScreen';

<MessagingScreen
  conversationId="conv-123"
  currentUserId="user-1"
  recipientName="Alice Johnson"
  onBack={() => navigation.goBack()}
/>
```

---

## Project Structure

Navigation is file-based (Expo Router, `package.json` `main` is
`expo-router/entry`). Every screen is reached from a route file:

```
app/_layout.tsx            root providers + stack
app/index.tsx              redirects to (auth)/login or (app)/home
app/(auth)/login, register
app/(app)/home             hub: links to every screen below
app/(app)/explore, bounties, bounty?id=, creators, creator?id=,
         messages, activity, profile, audio, biometric-auth, preferences
```

Route strings live in `src/constants/routes.ts`; `src/__tests__/routes.test.ts`
fails if a route has no matching file under `app/`. Shared code is under
`src/` (components, screens, hooks, services, store, theme, i18n, offline,
database, messaging, types, utils).

## Installation

```bash
cd mobile
npm install
# or
yarn install
```

## Running the App

### Development

```bash
npm start          # Start the Expo dev server (Metro bundler + QR code)
npm run ios        # expo run:ios — build and run on the iOS simulator
npm run android    # expo run:android — build and run on the Android emulator
```

There is no `npm run web` script — this app does not currently support
running in a browser.

### Production Build

```bash
npm run build:ios      # eas build --platform ios
npm run build:android  # eas build --platform android
```

## Dependencies

See `package.json`; versions follow the Expo SDK 56 bundled set
(`npx expo install --check`). Notable ones:

- **Core**: `expo` ~56, `react` 19.2, `react-native` 0.85, `expo-router` (file-based routing, the app's entry point)
- **Messaging security**: `@signalapp/libsignal-client` (Signal protocol E2E encryption), `expo-secure-store`
- **Offline storage**: `@nozbe/watermelondb`, `@react-native-async-storage/async-storage`, `@react-native-community/netinfo`
- **Media**: `expo-audio` (background playback + lock-screen controls)
- **Animation/gestures**: `react-native-reanimated` 4 (+ `react-native-worklets`), `react-native-gesture-handler`

## Testing

```bash
npm test          # jest
npm run test:watch
```

`npm run typecheck` runs `tsc --noEmit`. Tests use the `jest-expo` preset.

### End-to-end (Maestro)

Sign-in and bounty-browsing flows, run on a real Android emulator in CI
(`.github/workflows/mobile-e2e.yml`). See
[`docs/E2E_TESTING.md`](guides/E2E_TESTING.md) for how to run them locally
and why sign-in uses a dedicated `"e2e"` build profile.

## Features

### Offline Support
- Automatic data caching with AsyncStorage
- Offline operation queue
- Network state detection
- Stale data indicators
- Pull-to-refresh

### Theme Support
- Light and dark modes
- System theme detection
- Persistent theme preference
- Smooth theme transitions

### Performance
- Optimized FlatList rendering
- Memoized components
- Debounced validation
- Zero frame drops
- Efficient re-renders

### Accessibility
- ARIA labels and roles
- Screen reader support
- Keyboard navigation
- High contrast support
- Semantic HTML

## Environment Variables

Create a `.env` file in the mobile directory:

```env
EXPO_PUBLIC_API_URL=https://api.stellar.com
# Next.js web app origin for /api routes such as messages, creators, push registration, and translation.
EXPO_PUBLIC_WEB_API_URL=https://tamgora.app
EXPO_PUBLIC_WS_URL=wss://api.stellar.com/ws
EXPO_PUBLIC_STELLAR_NETWORK=testnet
```

## Contributing

1. Create a feature branch
2. Implement changes
3. Run `npm test` (there's no separate type-check/lint script here — see Testing above)
4. Test on iOS and Android
5. Submit pull request

## License

MIT License - See LICENSE file for details

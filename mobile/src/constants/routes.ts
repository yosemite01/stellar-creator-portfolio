/**
 * Typed route constants for the app's file-based (Expo Router) navigation.
 *
 * These are the single source of truth for navigation targets. No route
 * strings should be hardcoded anywhere outside of this file — import `ROUTES`
 * (and the `AppRoute` type) instead so renames stay type-safe.
 */

/**
 * Map of every navigable destination in the app, grouped by route group.
 *
 * - `(auth)` — unauthenticated screens (login, onboarding)
 * - `(app)`  — authenticated screens (home, …)
 */
export const ROUTES = {
  /** Unauthenticated route group. */
  AUTH: {
    /** Login screen. */
    LOGIN: '/(auth)/login',
    /** Introductory registration flow. */
    REGISTER: '/(auth)/register',
  },
  /** Authenticated route group. */
  APP: {
    /** Authenticated home screen. */
    HOME: '/(app)/home',
    /** Mobile background audio playback screen. */
    AUDIO: '/(app)/audio',
    /** Multi-signature approval workflow. */
    MULTISIG: '/(app)/multisig',
    /** Peer-to-peer transfer flow. */
    P2P: '/(app)/p2p',
    /** Biometric authentication screen. */
    BIOMETRIC: '/(app)/biometric-auth',
    /** Comprehensive preferences screen. */
    PREFERENCES: '/(app)/preferences',
    /** Search across bounties and creators. */
    EXPLORE: '/(app)/explore',
    /** Full bounty list. */
    BOUNTIES: '/(app)/bounties',
    /** Creator / freelancer directory. */
    CREATORS: '/(app)/creators',
    /** A single creator's profile (`?id=`). */
    CREATOR: '/(app)/creator',
    /** Conversation view (`?conversationId=&recipientName=`). */
    MESSAGES: '/(app)/messages',
    /** Notifications / activity timeline. */
    ACTIVITY: '/(app)/activity',
    /** The signed-in user's profile. */
    PROFILE: '/(app)/profile',
    /** A single bounty's details (`?id=`). */
    BOUNTY: '/(app)/bounty',
  },
} as const;

/** Top-level route-group keys exported by {@link ROUTES}. */
export type RouteGroup = keyof typeof ROUTES;

type RouteValues<T> = T[keyof T];

/**
 * Union of every concrete route string declared in {@link ROUTES}
 * (e.g. `'/(auth)/login' | '/(auth)/register' | '/(app)/home'`).
 */
export type AppRoute = RouteValues<{
  [G in RouteGroup]: RouteValues<(typeof ROUTES)[G]>;
}>;

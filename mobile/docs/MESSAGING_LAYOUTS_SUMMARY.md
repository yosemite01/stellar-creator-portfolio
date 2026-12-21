# Direct Messaging Layout Architecture Summary

**Status**: Superseded

The alternate `MessagingScreenEnhanced` implementation was removed during
mobile screen consolidation so navigation has a single messaging screen.
The canonical implementation is `mobile/src/screens/MessagingScreen.tsx`,
registered as the `Messaging` route.

The multi-layout API described in earlier revisions of this document is no
longer shipped. If alternate messaging layouts are reintroduced, implement
them inside `MessagingScreen.tsx` rather than adding a parallel screen.

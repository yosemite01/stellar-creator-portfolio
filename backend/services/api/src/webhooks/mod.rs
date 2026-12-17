/// Webhook handling.
///
/// - `soroban` — Soroban event webhook registry and fire-and-forget delivery
///
/// Stripe payment webhooks are owned by the Next.js app
/// (`app/api/webhooks/stripe/route.ts` → `lib/payments/stripe-webhook.ts`),
/// which verifies Stripe signatures, applies events to the escrow state
/// machine idempotently and returns 5xx on failure so Stripe retries. The
/// former Rust `/webhooks/payment` handler only acknowledged events without
/// dispatching anything and was removed (#1907).
pub mod soroban;

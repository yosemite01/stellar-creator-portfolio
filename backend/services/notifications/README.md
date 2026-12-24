# stellar-notifications (Rust)

A small Rust service in the `backend/` Cargo workspace that delivers notifications over email, SMS and push. It is separate from the app's TypeScript notification system (see [below](#typescript-notification-system)).

## What it does today

- `NotificationDispatcher` (`src/dispatcher.rs`) routes a `Notification` to the provider for its channel and retries failed sends up to 3 attempts with exponential backoff (2 s, 4 s). `dispatch_with_preferences` returns a `PreferenceOptOut` error instead of sending when the user has disabled that channel.
- Providers:
  - **Email** (`src/email.rs`): SMTP via `lettre`'s blocking transport (TLS relay), run on `spawn_blocking`.
  - **SMS** (`src/sms.rs`): Twilio REST API.
  - **Push** (`src/push.rs`): stub. It validates the recipient and message and logs the send; no FCM/APNs call is made yet, even when `PUSH_APP_ID` is set.
- An actix-web server exposes `GET /health` and `GET /ready` for probes. `/ready` returns a fixed `ok` payload; it does not check dependencies.
- There is no queue consumer yet. Apart from the optional `SEND_TEST_NOTIFICATION` self-test, nothing feeds notifications into the dispatcher.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `NOTIFICATIONS_HOST` | `0.0.0.0` | Health server bind host |
| `NOTIFICATIONS_PORT` | `3003` | Health server port (invalid values fall back to 3003) |
| `SMTP_HOST` | `localhost` | SMTP server |
| `SMTP_PORT` | `587` | SMTP port |
| `SMTP_USER` / `SMTP_PASS` | empty | SMTP credentials; `SMTP_USER` is required when `SMTP_HOST` is not `localhost` |
| `SMTP_FROM` | `noreply@stellar.platform` | Sender address |
| `TWILIO_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER` | empty | Twilio credentials; SMS fails without them (a warning is logged at startup) |
| `PUSH_APP_ID` | unset | Marks push as configured (delivery is still stubbed) |
| `SEND_TEST_NOTIFICATION` | unset | If set, sends one test email to `test@example.com` at startup |
| `RUST_LOG` | `info,stellar_notifications=debug` | Log filter |

A `.env` file is loaded if present.

## Run and test

```bash
cd backend
cargo run -p stellar-notifications
cargo test -p stellar-notifications
```

## TypeScript notification system

In-app notifications, web push, digests and delivery hygiene are implemented in TypeScript, not in this service:

- Services: [`server/services/notifications/`](../../../server/services/notifications/) (`push-service.ts`, `dispatcher.ts`, `digest-service.ts`, `web-push.ts`, `push-hygiene.ts`, `rate-limiter.ts`, validators and types), with vitest tests in `__tests__/`.
- Routes: [`app/api/notifications/`](../../../app/api/notifications/) (list, `read-all`, `[id]/read`, `push`).

Run those tests with `pnpm test` from the repo root.

# Architecture

Stellar Creator Portfolio is a Next.js app where creators publish portfolios,
post and claim bounties, and get paid through Soroban escrow contracts. The
Next.js server is the main backend; a tier of Rust services and the contracts
live in `backend/`. For the box-by-box detail see
[docs/architecture/overview.md](docs/architecture/overview.md).

## Components

| Component | Path | Stack | Role |
| --- | --- | --- | --- |
| Web app + server | `app/`, `components/`, `lib/`, `server/` | Next.js 16 App Router, tRPC 11, Prisma 7, NextAuth | Pages; tRPC at `/api/trpc` (default API style, [ADR 0001](docs/adr/0001-api-style.md)); GraphQL at `/api/graphql`; REST only where tRPC is not viable |
| Startup hooks | `instrumentation.ts` | Next.js `register()` | Loads domain event listeners (`server/api/listeners.ts`) and starts OpenTelemetry when `OTEL_ENABLED`/`OTEL_EXPORTER_OTLP_ENDPOINT` is set |
| Background jobs | `server/jobs/` | TypeScript | Audit-log anchoring (and on-chain head verification), IPFS pin health, media transcoding, KYC upload clean-up and re-keying. SEP-24 status is polled per transaction via `POST /api/payments/sep24/[id]/poll` |
| Realtime | `server/realtime/` | WebSocket | Yjs collaboration (`collab.ts`) and WebRTC signaling (`signaling.ts`), run as separate processes |
| Stellar access | `server/stellar/` | Stellar SDK | Soroban RPC client, contract calls, TS event indexer |
| Rust services | `backend/services/` | Actix-web | `api`, `auth`, `indexer` (contract events to Postgres), `notifications`, `discovery`, shared `common`. Webhooks are owned by the Next.js app |
| Contracts | `backend/contracts/` | Soroban | `bounty`, `escrow`, `freelancer`, `governance`, `identity`, `referral`, `core`, `insurance`, `oracle`, `stellar_insights`, `ttl`, `upgradeable` |
| Contract clients | `packages/contracts-ts/` | TypeScript | Generated bindings used by the web app |
| Mobile | [`mobile/`](mobile/README.md) | Expo SDK 56, expo-router | File-based routes in `mobile/app/` ([guide](mobile/docs/GUIDE.md)); calls the web app's API |

Data stores: PostgreSQL via Prisma (system of record), Redis (cache, rate limits,
leaderboard), S3 (media, signed URLs), Elasticsearch (search, optional), IPFS (pinned
portfolio media).

External services: ClamAV `clamd` scans KYC uploads (`CLAMD_HOST`/`CLAMD_PORT`;
production fails closed with 503 without it), Firebase Cloud Messaging sends mobile
push via `firebase-admin` (`FIREBASE_PROJECT_ID`/`CLIENT_EMAIL`/`PRIVATE_KEY`;
without them push reports "not configured"), Stripe and Soroban for payments.

## Data flow

```mermaid
flowchart LR
  W[Web app] --> N
  M[Mobile app] --> N
  subgraph N["Next.js server"]
    T[tRPC / GraphQL / REST]
    J[Jobs]
    RT[Realtime WS]
  end
  T --> PG[(PostgreSQL)]
  T --> RD[(Redis)]
  T --> S3[(S3 / IPFS)]
  T -- invoke --> RPC[Soroban RPC / Horizon]
  J --> PG
  J --> RPC
  W <--> RT
  subgraph R["Rust services (backend/)"]
    API[api] --- AU[auth]
    IX[indexer]
    NO[notifications]
  end
  RPC --> C[(Soroban contracts)]
  IX -- events --> PG
  RPC --> IX
  API --> PG
  NO --> PG
```

1. Clients call tRPC (or GraphQL, which enforces depth and cost limits in
   `server/graphql/security.ts`). Handlers read and write Postgres through Prisma.
2. Payments and bounty actions build Soroban transactions against the
   contracts; contract IDs come from `NEXT_PUBLIC_*_CONTRACT_ID` env vars and
   recorded deployments in `deployments/`.
3. Contract events reach Postgres through two indexers (TS in
   `server/stellar/soroban-indexer.ts`, Rust in `backend/services/indexer/`).
   Check which one a feature reads from before changing either.

## Deploy topology

- Web app: Vercel. Previews per branch; production is deployed by the
  `deploy-frontend` job in `deploy-mainnet.yml` on a tagged release. CSP is
  enforced on previews/staging and report-only in production until `CSP_ENFORCE`
  is flipped ([csp-policy.md](docs/security/csp-policy.md)).
- Kubernetes via the Helm umbrella chart in [`helm/`](helm/Chart.yaml): sub-charts
  `next-app`, `api`, `auth`, `indexer`, `notifications`. Postgres, Redis and the
  collab server have raw charts in [`infrastructure/k8s/`](infrastructure/k8s/README.md).
  `helm.yml` lints and renders the charts in CI.
- Images: `Dockerfile.app` (Next.js), `backend/Dockerfile.api` (Rust API),
  `Dockerfile.contracts` (reproducible contract builds). `docker-compose.yml` runs Postgres, Redis and
  the Rust services locally (the Next.js app runs with `pnpm dev`).
- Contracts: `deploy-contracts.yml` (testnet) and `deploy-mainnet.yml` (tagged
  release, simulate then deploy; stellar-cli 30.1.0 via `.github/actions/setup-stellar-cli`); see
  [backend/docs/contracts/deploy-and-upgrade.md](backend/docs/contracts/deploy-and-upgrade.md).
- Mobile: EAS builds. `ota-release.yml` still builds bsdiff patches for the custom
  OTA client that was removed from the app, so nothing consumes them.
- Toolchain versions (Node 22, pnpm 10.33.0, stellar-cli 30.1.0): [.github/TOOLCHAIN.md](.github/TOOLCHAIN.md).

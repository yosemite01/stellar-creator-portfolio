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
| Background jobs | `server/jobs/` | TypeScript | SEP-24 polling, audit-log anchoring, IPFS pin health, media transcoding, KYC upload clean-up and re-keying |
| Realtime | `server/realtime/` | WebSocket | Yjs collaboration (`collab.ts`) and WebRTC signaling (`signaling.ts`), run as separate processes |
| Stellar access | `server/stellar/` | Stellar SDK | Soroban RPC client, contract calls, TS event indexer |
| Rust services | `backend/services/` | Actix-web | `api`, `auth`, `indexer` (contract events to Postgres), `notifications`, `discovery`, shared `common` |
| Contracts | `backend/contracts/` | Soroban | `bounty`, `escrow`, `freelancer`, `governance`, `identity`, `referral`, `core`, `insurance`, `oracle`, `stellar_insights`, `ttl`, `upgradeable` |
| Contract clients | `packages/contracts-ts/` | TypeScript | Generated bindings used by the web app |
| Mobile | [`mobile/`](mobile/README.md) | Expo / React Native, expo-router | Same tRPC/GraphQL/realtime surfaces as the web app |

Data stores: PostgreSQL via Prisma (system of record), Redis (cache, rate limits,
leaderboard), S3 (media, signed URLs), Elasticsearch (search, optional), IPFS (pinned
portfolio media).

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

- Kubernetes via the Helm umbrella chart in [`helm/`](helm/Chart.yaml): sub-charts
  `next-app`, `api`, `auth`, `indexer`, `notifications`. Postgres, Redis and the
  collab server have raw charts in [`infrastructure/k8s/`](infrastructure/k8s/README.md).
  `helm.yml` lints and renders the charts in CI.
- Images: `Dockerfile.app` (Next.js), `backend/Dockerfile.api` (Rust API),
  `Dockerfile.contracts` (reproducible contract builds). `docker-compose.yml` runs Postgres, Redis and
  the Rust services locally (the Next.js app runs with `pnpm dev`).
- Contracts: `deploy-contracts.yml` (testnet) and `deploy-mainnet.yml` (tagged
  release, simulate then deploy); see
  [backend/docs/contracts/deploy-and-upgrade.md](backend/docs/contracts/deploy-and-upgrade.md).
- Mobile: EAS builds and OTA updates (`ota-release.yml`).

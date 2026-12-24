# Backend

Rust services and Soroban smart contracts for Stellar Creator Portfolio. The Next.js app's own server-side TypeScript lives in the repository-root `server/` directory, not here.

## Layout

| Path | Contents |
| --- | --- |
| `contracts/` | Soroban contracts (bounty, escrow, freelancer, governance, identity, oracle, …) |
| `services/` | Rust services: `api`, `auth`, `indexer`, `notifications`, `discovery`, `common` |
| [`limit/`](limit/README.md) | API rate-limiting middleware |
| [`migrations/`](migrations/README.md) | SQL migrations |
| `tests/` | Integration tests |
| `grafana/` | Dashboards and provisioning |
| `docs/` | Backend documentation |

## Quick start

```bash
cargo build
cargo test --workspace                          # unit + contract tests
cargo run --bin stellar-api -- --port 3001      # API server
docker-compose -f docker-compose.yml up         # local Postgres / PgBouncer stack
```

Integration tests need `TEST_DATABASE_URL`; see the [backend guide](docs/GUIDE.md#running-integration-tests-locally-issues-1584).

## Documentation

- [Backend guide](docs/GUIDE.md) — architecture, contracts, services, database schema, deployment, benchmarks, testing, troubleshooting
- Contracts: [deploy & upgrade process](docs/contracts/deploy-and-upgrade.md), [deployments](docs/contracts/deployments.md), [identity verification](docs/contracts/identity-verification.md), [governance voting](docs/contracts/governance-voting.md), [sequence-number management](docs/contracts/SOROBAN_SEQUENCE_MANAGEMENT.md)
- Services: [SEP-24 transaction tracking](docs/SEP24_TRANSACTION_TRACKING.md), [service discovery](docs/SERVICE_DISCOVERY.md), [deadlock prevention](docs/DEADLOCK_PREVENTION.md)

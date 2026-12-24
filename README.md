# Stellar Creator Portfolio

A Next.js application for creators to showcase portfolios, manage bounties, and collaborate on Stellar projects, backed by Rust services and Soroban smart contracts.

## Repository structure

| Path | What it is | Docs |
| --- | --- | --- |
| `app/`, `components/`, `hooks/`, `lib/`, `server/` | Next.js web app (App Router, tRPC, Prisma) | [`docs/`](docs/README.md) |
| [`backend/`](backend/README.md) | Rust services and Soroban contracts | [`backend/docs/`](backend/docs/) |
| [`mobile/`](mobile/README.md) | Expo / React Native app | [`mobile/docs/`](mobile/docs/) |
| [`packages/`](packages/) | Shared packages (generated contract clients) | — |
| `prisma/` | Database schema and migrations | [`prisma/MIGRATIONS.md`](prisma/MIGRATIONS.md) |
| `e2e/`, `__tests__/`, `load-tests/` | Playwright, unit/integration and k6 tests | [`e2e/`](e2e/README.md), [`load-tests/`](load-tests/README.md) |
| `helm/`, `infrastructure/`, `deployments/` | Deployment config and recorded contract deployments | — |

## Getting started

```bash
pnpm install                  # also runs prisma generate
cp .env.example .env.local    # fill DATABASE_URL etc.
pnpm dev                      # Next.js on http://localhost:3000
pnpm typecheck && pnpm lint && pnpm test
pnpm test:e2e                 # Playwright
# Rust API + canonical contracts
cd backend && cargo test --workspace
```

`make check-all` runs the same checks as CI.

## API style

tRPC is the default API style for new endpoints; REST routes under `app/api/**/route.ts` are reserved for cases where tRPC is not viable and must carry an `// api-style: rest` comment (enforced by `pnpm lint`). See [ADR 0001](docs/adr/0001-api-style.md).

## Documentation

- [Documentation index](docs/README.md)
- [ARCHITECTURE.md](ARCHITECTURE.md) (components, data flow, deploy topology), [detailed overview](docs/architecture/overview.md) and [feature notes](docs/architecture/FEATURE_NOTES.md)
- [Backend guide](backend/docs/GUIDE.md) and [contract deploy & upgrade process](backend/docs/contracts/deploy-and-upgrade.md)
- [Completed issue write-ups](docs/issues/README.md)
- [Change log](CHANGES.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

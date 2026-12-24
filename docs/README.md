# Documentation

Project-wide documentation for **stellar-creator-portfolio**. Each app also keeps its own docs next to its code:

| App | Docs |
| --- | --- |
| Web app (Next.js, repository root) | this folder — see [`frontend/`](frontend/) for web-specific notes |
| Backend (Rust services, Soroban contracts) | [`backend/docs/`](../backend/README.md#documentation) |
| Mobile (Expo) | [`mobile/docs/`](../mobile/README.md#documentation) |

## Layout of this folder

| Folder | What it covers |
| --- | --- |
| [`guides/`](guides/) | [Test database & integration testing](guides/TEST_DATABASE.md) |
| [`architecture/`](architecture/) | [Overview](architecture/overview.md), [feature notes](architecture/FEATURE_NOTES.md), auth unification, payments, media pipeline, IPFS redundancy, search, system of record, N+1 optimisation, leaderboard, referrals |
| [`frontend/`](frontend/) | Accessibility of payment flows, hydration fixes, i18n/RTL, PWA background sync, RSC migration, request-ID error tracing |
| [`security/`](security/) | Admin RBAC, audit hash chain, authorization migration, CSP, secret management |
| [`operations/`](operations/) | Database backup and restore runbooks, secret rotation, maintenance notes |
| [`adr/`](adr/) | Architecture decision records |
| [`design/`](design/README.md) | Design specs for planned work |
| [`planning/`](planning/) | [Backlog](planning/BACKLOG.md) and [implementation notes](planning/IMPLEMENTATION_NOTES.md) |
| [`issues/`](issues/README.md) | Write-ups for completed issues and [shipped features](issues/FEATURES_SHIPPED.md) |

## Getting started

- [Project README](../README.md) — overview, setup and local development
- [Environment configuration](../.env.example) — required environment variables
- [Contributing](../CONTRIBUTING.md)

When adding documentation, put it in the folder above that matches its scope (or the app's own `docs/` folder) and link it from this index.

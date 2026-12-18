# Stellar Creator Portfolio

A Next.js + Rust workspace for creator portfolios, payouts, escrow milestones, media processing, and search.

## Getting started

```bash
git clone https://github.com/yosemite01/stellar-creator-portfolio.git
cd stellar-creator-portfolio
pnpm install                  # also runs prisma generate
cp .env.example .env.local    # fill DATABASE_URL etc.
pnpm dev                      # Next.js on http://localhost:3000
pnpm typecheck && pnpm lint && pnpm test
pnpm test:e2e                 # Playwright
# Rust API + canonical contracts
cd backend && cargo test --workspace
```

`make check-all` runs the same checks as CI.

## Search behaviour

Search is implemented in `server/services/search.ts` with shared helpers in `lib/search-utils.ts`.

- **Relevance ranking:** exact matches rank first, followed by prefix and token matches. Results are ordered deterministically so fixture-based relevance tests can assert stable ordering.
- **Typo tolerance:** queries tolerate small edit distances (for example, a single transposition or substitution) so near-miss terms still match relevant records.
- **Pagination:** search results support `page` and `pageSize` (or equivalent limit/offset) parameters, with stable ordering across pages and metadata for total counts.

When changing search ranking, typo tolerance, or pagination, update the fixture-based tests in `__tests__/` and keep this section in sync with user-visible behaviour.

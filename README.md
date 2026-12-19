# Stellar Creator Portfolio

A Next.js + Prisma application for showcasing Stellar creator portfolios, with a Rust API backend and canonical contracts.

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

## Prisma migrations and schema drift

CI runs a drift gate that compares `prisma/schema.prisma` against the committed migrations using `prisma migrate diff`. If the schema and migrations disagree, the CI job fails.

When you change `prisma/schema.prisma`, generate and commit a migration so the drift check stays green:

```bash
pnpm prisma migrate dev --name <descriptive-name>
```

To reproduce the CI check locally:

```bash
pnpm prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "$SHADOW_DATABASE_URL" \
  --exit-code
```

A non-zero exit code means there is drift between the schema and the migrations.

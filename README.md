# Stellar Creator Portfolio

A Next.js application for creators to showcase portfolios, manage bounties, and collaborate on Stellar projects.

## API style

**tRPC is the default API style for new endpoints.** Add client-facing endpoints to `server/api/router.ts` using `publicProcedure` / `protectedProcedure` with zod input schemas. Business logic belongs in `lib/` or `server/services`; routers are thin adapters.

REST routes under `app/api/**/route.ts` are reserved for cases where tRPC is not viable (third-party callers/webhooks, streaming or binary responses, publicly cacheable endpoints, OAuth callbacks). Any new REST route must include an `// api-style: rest` comment explaining why tRPC was not used; `pnpm lint` enforces this.

See [`docs/adr/0001-api-style.md`](docs/adr/0001-api-style.md) for the decision, migration plan, and enforcement details.

## Documentation

Start at the [docs index](docs/README.md) for architecture decision records, guides, and the [archived issue write-ups](docs/archive/issues/README.md).

## Batch endpoints

`POST /api/creators/reputation/batch` and `POST /api/creators/reviews/batch` accept a list of creator ids and return results in a single request:

- **Batch size cap** — at most **100 ids** per request; larger batches are rejected with `400 Bad Request`.
- **zod validation** — request bodies are validated at the boundary; malformed payloads are rejected with `400 Bad Request`.
- **Caching** — batch responses are cached to avoid repeated heavy queries for identical id lists.

## Error reporting endpoint

`POST /api/errors/log` accepts unauthenticated client error reports and is therefore protected against abuse:

- **Per-IP rate limiting** — requests exceeding the per-IP limit receive `429 Too Many Requests`.
- **Payload size cap** — oversized error reports are rejected before being logged.
- **Sampling** — only a sampled subset of client error reports is persisted, bounding log volume and cost.

## Web vitals endpoint

`POST /api/analytics/vitals` accepts anonymous web-vitals reports and is protected against abuse:

- **zod validation** — payloads are validated at the boundary; invalid payloads are rejected with `400 Bad Request`.
- **Per-IP rate limiting** — requests exceeding the per-IP limit receive `429 Too Many Requests`.
- **Outlier filtering** — metric values outside plausible ranges are dropped before being recorded.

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

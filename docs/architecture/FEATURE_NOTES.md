# Feature notes

Behaviour notes for individual endpoints and platform features. Moved here from the root README.

### Batch endpoints

`POST /api/creators/reputation/batch` and `POST /api/creators/reviews/batch` accept a list of creator ids and return results in a single request:

- **Batch size cap** — at most **100 ids** per request; larger batches are rejected with `400 Bad Request`.
- **zod validation** — request bodies are validated at the boundary; malformed payloads are rejected with `400 Bad Request`.
- **Caching** — batch responses are cached to avoid repeated heavy queries for identical id lists.

### Error reporting endpoint

`POST /api/errors/log` accepts unauthenticated client error reports and is therefore protected against abuse:

- **Per-IP rate limiting** — requests exceeding the per-IP limit receive `429 Too Many Requests`.
- **Payload size cap** — oversized error reports are rejected before being logged.
- **Sampling** — only a sampled subset of client error reports is persisted, bounding log volume and cost.

### Web vitals endpoint

`POST /api/analytics/vitals` accepts anonymous web-vitals reports and is protected against abuse:

- **zod validation** — payloads are validated at the boundary; invalid payloads are rejected with `400 Bad Request`.
- **Per-IP rate limiting** — requests exceeding the per-IP limit receive `429 Too Many Requests`.
- **Outlier filtering** — metric values outside plausible ranges are dropped before being recorded.

### Hydration E2E gate

Playwright E2E tests capture browser console warnings and fail the run on React hydration mismatches (`lib/hydration/`). Any hydration error or warning surfaced during E2E is treated as a test failure, so `pnpm test:e2e` (and `make check-all`) act as a hydration gate in CI.

### Service worker and PWA updates

The service worker (`lib/sw/`) and PWA helpers (`lib/pwa/`) version their caches by the build id, so a new deploy never serves stale bundles. When a new version is detected, users are prompted to reload to pick up the update. API requests are handled network-first, falling back to cache only when offline.

### Indexer singleton

The indexer (`backend/services/indexer/`) must run as a single active instance to avoid double-processing events. The Helm chart (`helm/charts/indexer/`) enforces this via leader election (lease) and/or a single-replica `Recreate` deployment strategy, so scaling up does not produce duplicate projections or notifications.

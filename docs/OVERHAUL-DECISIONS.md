# Overhaul decisions

One line per half-built feature: kept+wired / deleted, and why.

- Media pipeline (server/services/media-pipeline.ts): kept+wired. #2055 replaced the working `MediaPipelineService` (used by the upload, transcode, status, playback and webhook routes and the worker) with a helper that called a backend API that doesn't exist. Restored the service and its #1770 test suite, then put back #1966's timeout/retry (`MEDIA_TRANSCODE_TIMEOUT_MS`, `MEDIA_TRANSCODE_MAX_RETRIES`) and `markFailed` on top.
- Tracing (server/services/tracing.ts): kept+wired. #2059 removed `prismaTracingExtension`, `addEvent`, `setAttribute` and friends, which lib/prisma.ts and the Stellar circuit breaker still use, and switched to the Prisma `$use` middleware that Prisma 7 no longer has. Restored the Prisma 7 extension API. Kept #2059's `parseSampleRate` and inject/extract helpers. The sampling ratio is now read at init (`OTEL_TRACE_SAMPLE_RATE`, alias `TRACING_SAMPLE_RATIO`) through `buildSampler`.
- Mobile navigation (mobile/src/index.tsx, navigation/AppNavigator): deleted. expo-router is the real entry. The react-navigation tree was never mounted. Its real screens were moved into app/(app) routes.
- Mobile Activity, Profile, bounty details (ActivityScreen, ProfileScreen, DetailsView): kept+wired as /activity, /profile, /bounty?id=. All three are API-backed. Home links to Activity and Profile, and activity events open the bounty route.
- Mobile MiniPlayer: kept+wired. It is mounted in the (app) layout and driven by the shared audio service.
- Mobile Dashboard: deleted. It showed mock data only and no analytics endpoint exists.
- Mobile EmailVerification: deleted. It reported success on a 1.5 s timer and never called the API.
- Mobile PaymentComplete: deleted. Nothing in the app or the web redirects to it.
- Mobile BountyDetail stub: deleted. It only showed the id. /bounty (DetailsView) replaces it.
- Mobile ImagePicker / ImageEditor: deleted. The upload was simulated and expo-image-picker was never a dependency.
- Mobile Theme/Notification settings screens: deleted. They duplicated PreferencesScreen (/preferences).
- Mobile live streaming (StreamHost/Viewer, WebRTC): deleted. The backend has no signalling server.
- Mobile PortfolioUpload + presigned bucket upload + ESRGAN upscaling: deleted. The backend has no presign endpoint, and the ONNX model was never shipped.
- Mobile keyboard avoidance (useKeyboardAvoidance.ts, a .ts file containing JSX): deleted. No screen used it.
- Mobile ffmpeg trimming, Yjs canvas, AR, DID, OCR-KYC, tipping, telemetry, geofencing, OTA, app-icon, rating, share, focus timer: deleted. All were unreachable from any route.
- Mobile audio (expo-av) / QR scanner (expo-barcode-scanner): kept, ported to expo-audio and expo-camera. Both old packages are gone in Expo SDK 56.
- Platform/CI: GitHub Actions pinned to commit SHAs (tag in comment) and Docker base images pinned to digests. Kept: Dependabot/Renovate bumps both.
- Platform/CI: Node unified on 22 LTS (.nvmrc + node-version-file, engines >=22.19.0), pnpm 10.33.0 / npm 10.9 via packageManager. Kept: one toolchain across SI, SCP and SGW (.github/TOOLCHAIN.md).
- Platform/CI: least-privilege `permissions:` (write scopes moved to the jobs that use them) and `${{ github.workflow }}-PR` concurrency (cancel-in-progress only for pull_request). Kept. Job names unchanged.
- Platform/CI: Renovate (#2071) is the only update tool. There is no dependabot.yml, so nothing double-runs. renovate.json now pins Docker digests and holds Node majors.
- Platform/CI: shared .github/actions/setup-stellar-cli (stellar-cli 30.1.0 via cargo install --locked, plus libdbus-1-dev/libudev-dev/pkg-config, cached per version). It replaces the tarball and unversioned `--features opt` installs.
- CSP: staged rollout kept and wired. Enforced on Vercel preview/APP_ENV=staging, report-only in production; CSP_ENFORCE=true|false overrides. Production NOT flipped (docs/security/csp-policy.md "Staged rollout").
- IPFS pin health (lib/ipfs/health-monitor.ts): kept+wired. The #1973 failure-rate report had dropped the sweep summary that the cron route and job read. Put back `totalChecked`, `healthy`, `repaired` and the other counts alongside the alerts. A re-pinned provider counts as healthy again.
- SEP-24 background poller (server/jobs/sep24-poller.ts + test): deleted. Nothing scheduled it, it called a `sep24.getTransaction` that doesn't exist, its test used jest in a vitest repo, and a server cron has no per-user SEP-10 token anyway. Per-transaction polling stays in `pollSep24Transaction` and `POST /api/payments/sep24/[id]/poll`.
- SEP-24 client (lib/stellar/sep24.ts): kept. Put back `fetchTransaction`, `PollOptions` and `pollUntilTerminal` (fixed interval, rides out transient failures, returns the last known status when the poll budget runs out), and the anchor error-detail and missing url/id checks that #2059 dropped. Kept #2059's backoff `pollTransaction`. Removed the unused `openInteractiveWindow`.
- Audit anchoring verification (#1975): kept+wired. Implemented `verifyAnchoredChainHead`, which reads the `audit_chain_head` data entry over RPC (new guarded `getLedgerEntries`), compares it with the last locally anchored entry and checks chain integrity. Also implemented the pure helper `verifyAnchoredHeads`.
- Escrow milestones (server/services/escrow-milestones.ts): kept+wired. #2055 rewrote the service and lost Dispute records, the deadline window, `listEscrowsForUser`, the bounty-completion side effect and the resolution summary that the admin resolve and dispute-deadline routes read. Restored the service and its route tests. Kept #2055's `MILESTONE_TRANSITIONS`/`canTransition` table.
- Payout ledger (#1963): kept+wired. Added the `recordBalancedMovements` that payout-service already called: all-or-nothing net+fee legs. Rewrote __tests__/payout-ledger.test.ts against the real ledger API; the old test targeted functions that never existed.
- GDPR async data export (#1919): kept+wired. The migration `20261217000001_data_export_jobs` was merged without its Prisma model. Added `DataExportJob` and `DataExportJobStatus` to schema.prisma to match the SQL.
- /api/files (+ lib/files.ts, __tests__/files.test.ts) from #2063: deleted. There is no `File` model, nothing calls the route, and the test mocked the module it claimed to test. /dashboard/files already shows quota from PinnedFile. IPFS unpin/delete needs a product decision.
- Escrows dashboard (#1989 WebSocket rewrite): reverted to the working `EscrowDashboard` page. The rewrite never loaded data and imported a hook that doesn't exist. The real-time WebSocket feed was not built.
- Earnings dashboard date filter (#1988): kept+wired. `?startDate=`/`?endDate=` now seed the dashboard's own date inputs, so there is one filter. Removed the unused duplicate `filterByDateRange`/`earningsToCSV` from lib/export-utils.ts. The test now covers the real earnings-data functions.
- Leaderboard cache (#1991): kept+wired. Added `revalidateLeaderboardCache()`, which the reputation cron now calls. The leaderboard page imports the tag instead of exporting it, because Next.js rejects non-page exports. The test now covers the real `getLeaderboard`.

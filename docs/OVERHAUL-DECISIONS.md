# Overhaul decisions

One line per half-built feature: kept+wired / deleted, and why.

- Media pipeline (server/services/media-pipeline.ts): kept+wired. #2055 replaced the working `MediaPipelineService` (used by the upload, transcode, status, playback and webhook routes and the worker) with a helper that called a backend API that doesn't exist. Restored the service and its #1770 test suite, then put back #1966's timeout/retry (`MEDIA_TRANSCODE_TIMEOUT_MS`, `MEDIA_TRANSCODE_MAX_RETRIES`) and `markFailed` on top.
- Tracing (server/services/tracing.ts): kept+wired. #2059 removed `prismaTracingExtension`, `addEvent`, `setAttribute` and friends, which lib/prisma.ts and the Stellar circuit breaker still use, and switched to the Prisma `$use` middleware that Prisma 7 no longer has. Restored the Prisma 7 extension API. Kept #2059's `parseSampleRate` and inject/extract helpers. The sampling ratio is now read at init (`OTEL_TRACE_SAMPLE_RATE`, alias `TRACING_SAMPLE_RATIO`) through `buildSampler`.

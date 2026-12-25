/**
 * OpenTelemetry Distributed Tracing Service  (#639)
 *
 * Provides zero-overhead distributed tracing across Express/tRPC, Next.js API routes,
 * and Prisma middleware with W3C traceparent propagation to Jaeger or Datadog.
 *
 * Architecture:
 *  • Node SDK initialization with BatchSpanProcessor (async export, <1ms overhead)
 *  • tRPC middleware that creates a root span per procedure call
 *  • Prisma middleware that creates child spans for every DB query
 *  • Request context propagation via `AsyncLocalStorage` (Node.js native, zero-copy)
 *  • Exporters: OTLP (Jaeger/Datadog), Console (dev)
 *
 * Zero-performance-degradation design:
 *  • Batched span export (max 512 spans, 5s flush interval)
 *  • Sampling: 100% in dev, configurable in prod (default 10%)
 *  • Attribute limits: max 128 attrs/span, 1024 bytes/attr
 *  • Resource detection cached at init (1-time penalty)
 *
 * Cross-service unification (#1813):
 *  • Resource attributes, propagators and sampling are aligned with the Rust
 *    services (`backend/services/common/src/logging.rs`) so a single trace spans
 *    Next.js and Rust. Shared env contract:
 *      OTEL_SERVICE_NAME, OTEL_SERVICE_VERSION, OTEL_DEPLOYMENT_ENVIRONMENT,
 *      OTEL_TRACE_SAMPLE_RATE, OTEL_EXPORTER_OTLP_ENDPOINT
 */

import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { ConsoleSpanExporter } from '@opentelemetry/sdk-trace-node';
import { defaultResource, resourceFromAttributes } from '@opentelemetry/resources';
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
  ATTR_DEPLOYMENT_ENVIRONMENT_NAME,
} from '@opentelemetry/semantic-conventions';
import {
  context,
  trace,
  SpanStatusCode,
  INVALID_SPAN_CONTEXT,
  type Span,
  type Tracer,
} from '@opentelemetry/api';
import {
  W3CTraceContextPropagator,
  W3CBaggagePropagator,
  CompositePropagator,
} from '@opentelemetry/core';
import { BatchSpanProcessor, AlwaysOnSampler, ParentBasedSampler, TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-base';
import { logger } from '@/lib/logger';
import { Prisma } from '@/lib/generated/prisma/client';

// ── Configuration ────────────────────────────────────────────────────────────

const SERVICE_NAME = process.env.OTEL_SERVICE_NAME ?? 'stellar-creator-portfolio';
const SERVICE_VERSION =
  process.env.OTEL_SERVICE_VERSION ?? process.env.npm_package_version ?? '1.0.0';
const ENV =
  process.env.OTEL_DEPLOYMENT_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development';

/** Jaeger / Datadog OTLP endpoint (gRPC) */
const OTLP_ENDPOINT =
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? 'http://localhost:4317';

/**
 * Parse and clamp a sampling ratio to the valid [0, 1] range.
 * Invalid / non-numeric values fall back to the provided default so a typo in
 * `OTEL_TRACE_SAMPLE_RATE` never silently disables or floods tracing.
 */
export function parseSampleRate(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(1, Math.max(0, parsed));
}

/** Sample rate in production: 0.1 = 10% of traces (shared with Rust services) */
const DEFAULT_SAMPLE_RATE = ENV === 'production' ? 0.1 : 1.0;

/**
 * Resolve the sampling ratio at init time. `OTEL_TRACE_SAMPLE_RATE` is the
 * canonical variable; `TRACING_SAMPLE_RATIO` is accepted as an alias.
 */
export function resolveSampleRate(): number {
  return parseSampleRate(
    process.env.OTEL_TRACE_SAMPLE_RATE ?? process.env.TRACING_SAMPLE_RATIO,
    DEFAULT_SAMPLE_RATE,
  );
}

/** Enable OpenTelemetry (can be disabled in test environments) */
const OTEL_ENABLED = process.env.OTEL_ENABLED !== 'false';

/**
 * Shared propagators: W3C TraceContext (traceparent/tracestate) + W3C Baggage.
 * Must match the Rust services so context flows across the Next.js ↔ Rust boundary.
 */
const PROPAGATOR = new CompositePropagator({
  propagators: [new W3CTraceContextPropagator(), new W3CBaggagePropagator()],
});

// ── Global SDK instance ──────────────────────────────────────────────────────

let sdk: NodeSDK | null = null;
let tracer: Tracer | null = null;

/**
 * Sampler: always-on at ratio 1, otherwise parent-based with a ratio-based
 * root sampler (shared strategy with the Rust services).
 */
export function buildSampler(sampleRate: number = resolveSampleRate()) {
  return sampleRate >= 1
    ? new AlwaysOnSampler()
    : new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(sampleRate) });
}

// ── Initialization ───────────────────────────────────────────────────────────

/**
 * Initialize the OpenTelemetry SDK once at application startup.
 * This must be called before any instrumented code (tRPC, Prisma, HTTP handlers).
 *
 * Safe to call multiple times — subsequent calls are ignored.
 */
export function initializeTracing(): void {
  if (!OTEL_ENABLED) {
    logger.info('[Tracing] OpenTelemetry disabled via OTEL_ENABLED=false');
    return;
  }

  if (sdk) {
    logger.warn('[Tracing] OpenTelemetry already initialized');
    return;
  }

  // Resource: static metadata attached to every span (aligned with Rust services)
  const resource = defaultResource().merge(
    resourceFromAttributes({
      [ATTR_SERVICE_NAME]: SERVICE_NAME,
      [ATTR_SERVICE_VERSION]: SERVICE_VERSION,
      [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: ENV,
    }),
  );

  // Sampler: parent-based with ratio-based fallback (shared strategy with Rust)
  const sampleRate = resolveSampleRate();
  const sampler = buildSampler(sampleRate);

  // Exporter: OTLP (gRPC) for Jaeger/Datadog + Console for dev
  const otlpExporter = new OTLPTraceExporter({
    url: OTLP_ENDPOINT,
  });

  const exporters =
    ENV === 'development'
      ? [new ConsoleSpanExporter(), otlpExporter]
      : [otlpExporter];

  // Span processors: batched export (low overhead)
  const spanProcessors = exporters.map(
    (exporter) =>
      new BatchSpanProcessor(exporter, {
        maxQueueSize: 2048,
        maxExportBatchSize: 512,
        scheduledDelayMillis: 5000,
      }),
  );

  sdk = new NodeSDK({
    resource,
    sampler,
    spanProcessors,
    traceExporter: otlpExporter,
    textMapPropagator: PROPAGATOR,
    instrumentations: [
      getNodeAutoInstrumentations({
        // Disable noisy instrumentations
        '@opentelemetry/instrumentation-fs': { enabled: false },
        '@opentelemetry/instrumentation-dns': { enabled: false },
      }),
    ],
  });

  sdk.start();
  tracer = trace.getTracer(SERVICE_NAME, SERVICE_VERSION);

  logger.info('[Tracing] OpenTelemetry initialized', {
    service: SERVICE_NAME,
    env: ENV,
    endpoint: OTLP_ENDPOINT,
    sampleRate,
  });

  // Graceful shutdown on SIGTERM
  process.on('SIGTERM', async () => {
    try {
      await sdk?.shutdown();
      logger.info('[Tracing] OpenTelemetry SDK shut down');
    } catch (err) {
      logger.error('[Tracing] Error during shutdown', { err: String(err) });
    }
  });
}

/**
 * Get the global tracer instance.
 * Returns null if tracing is not initialized — callers must check.
 */
export function getTracer(): Tracer | null {
  return tracer;
}

/**
 * Inject the active trace context into an outbound header carrier
 * (`traceparent`, `tracestate`, baggage). Returns the carrier.
 */
export function injectTraceContext<T extends Record<string, string>>(
  carrier: T = {} as T,
): T {
  PROPAGATOR.inject(context.active(), carrier, {
    set: (c, key, value) => {
      (c as Record<string, string>)[key] = value;
    },
  });
  return carrier;
}

/**
 * Extract a W3C trace context from an inbound header carrier.
 * Returns the active context when no valid `traceparent` is present.
 */
export function extractTraceContext(carrier: Record<string, string | undefined>) {
  return PROPAGATOR.extract(context.active(), carrier, {
    get: (c, key) => (c as Record<string, string | undefined>)[key],
    keys: (c) => Object.keys(c),
  });
}

// ── tRPC middleware ──────────────────────────────────────────────────────────

export interface TracingMiddlewareContext {
  /** Request headers (used to extract traceparent) */
  headers?: Headers | { get(name: string): string | null };
}

/**
 * tRPC middleware that creates a root span for every procedure call.
 *
 * Usage in `server/api/trpc.ts`:
 * ```ts
 * import { tracingMiddleware } from '@/server/services/tracing';
 *
 * const t = initTRPC.context<Context>().create();
 * export const publicProcedure = t.procedure.use(tracingMiddleware);
 * export const protectedProcedure = t.procedure
 *   .use(enforceUserIsAuthed)
 *   .use(tracingMiddleware);
 * ```
 */
export function tracingMiddleware<T extends TracingMiddlewareContext>(
  opts: { ctx: T; next: () => Promise<unknown>; path: string; type: string },
): Promise<unknown> {
  if (!tracer) {
    // Tracing not initialized — pass through
    return opts.next();
  }

  // Extract parent context from traceparent header (if present)
  const headers = opts.ctx.headers;
  let parentContext = context.active();
  if (headers) {
    const traceparent =
      (headers as Headers).get?.('traceparent') ??
      (headers as any).traceparent;
    if (traceparent) {
      // Parse W3C traceparent into active context using the shared propagator
      parentContext = PROPAGATOR.extract(context.active(), { traceparent }, {
        get: (carrier, key) => (carrier as Record<string, string>)[key],
        keys: (carrier) => Object.keys(carrier),
      });
    }
  }

  const span = tracer.startSpan(
    `trpc.${opts.type}.${opts.path}`,
    {
      attributes: {
        'rpc.system': 'trpc',
        'rpc.service': SERVICE_NAME,
        'rpc.method': opts.path,
        'rpc.procedure_type': opts.type,
      },
    },
    parentContext,
  );

  return context.with(trace.setSpan(parentContext, span), async () => {
    try {
      const result = await opts.next();
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.message : String(err),
      });
      span.recordException(err as Error);
      throw err;
    } finally {
      span.end();
    }
  });
}

// ── Prisma middleware ────────────────────────────────────────────────────────

/**
 * Middleware-style wrapper that creates a child span for every database
 * query. Prisma 7 removed `$use`, so it is wired in through
 * `prismaTracingExtension` (a `$extends` query extension) below.
 */
export function createPrismaTracingMiddleware() {
  return async (params: any, next: (params: any) => Promise<any>) => {
    if (!tracer) {
      // Tracing not initialized — pass through
      return next(params);
    }

    const span = tracer.startSpan(`prisma.${params.model}.${params.action}`, {
      attributes: {
        'db.system': 'postgresql',
        'db.operation': params.action,
        'db.prisma.model': params.model ?? 'unknown',
      },
    });

    return context.with(trace.setSpan(context.active(), span), async () => {
      try {
        const result = await next(params);
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (err) {
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: err instanceof Error ? err.message : String(err),
        });
        span.recordException(err as Error);
        throw err;
      } finally {
        span.end();
      }
    });
  };
}

/**
 * Prisma Client query extension that wraps every operation (model queries
 * and raw queries) in a child span via createPrismaTracingMiddleware().
 *
 * Usage in `lib/prisma.ts`:
 * ```ts
 * const prisma = new PrismaClient({ adapter }).$extends(prismaTracingExtension);
 * ```
 */
const prismaTracingMiddleware = createPrismaTracingMiddleware();

export const prismaTracingExtension = Prisma.defineExtension({
  name: 'otel-tracing',
  query: {
    async $allOperations({ model, operation, args, query }) {
      return prismaTracingMiddleware({ model, action: operation, args }, (params) =>
        query(params.args),
      );
    },
  },
});

// ── Manual instrumentation helpers ───────────────────────────────────────────

/**
 * Wrap an async function with a custom span.
 *
 * @example
 * ```ts
 * const result = await withSpan('my-operation', async (span) => {
 *   span.setAttribute('user.id', userId);
 *   return await doWork();
 * });
 * ```
 */
export async function withSpan<T>(
  name: string,
  fn: (span: Span) => Promise<T>,
  attributes?: Record<string, string | number | boolean>,
): Promise<T> {
  if (!tracer) {
    // Tracing not initialized: hand callers a real no-op span so
    // span.setAttribute()/addEvent() calls do not throw.
    return fn(trace.wrapSpanContext(INVALID_SPAN_CONTEXT));
  }

  const span = tracer.startSpan(name, { attributes });

  return context.with(trace.setSpan(context.active(), span), async () => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.message : String(err),
      });
      span.recordException(err as Error);
      throw err;
    } finally {
      span.end();
    }
  });
}

/**
 * Get the current active span from the async context.
 * Returns null if no span is active.
 */
export function getCurrentSpan(): Span | null {
  return trace.getSpan(context.active()) ?? null;
}

/**
 * Add an attribute to the current active span (if any).
 * Safe to call when no span is active — no-op.
 */
export function setAttribute(
  key: string,
  value: string | number | boolean,
): void {
  const span = getCurrentSpan();
  if (span) {
    span.setAttribute(key, value);
  }
}

/**
 * Add an event (log line) to the current active span.
 */
export function addEvent(name: string, attributes?: Record<string, string>): void {
  const span = getCurrentSpan();
  if (span) {
    span.addEvent(name, attributes);
  }
}

/**
 * Record an exception on the current active span.
 */
export function recordException(err: Error): void {
  const span = getCurrentSpan();
  if (span) {
    span.recordException(err);
  }
}

/**
 * Extract the W3C traceparent header from the current active context.
 * Returns null if no active trace.
 *
 * Use this to manually propagate trace context to external services.
 */
export function getTraceparent(): string | null {
  const span = getCurrentSpan();
  if (!span) return null;

  const spanContext = span.spanContext();
  if (!spanContext.traceId) return null;

  // W3C traceparent format: version-traceId-spanId-flags
  const version = '00';
  const flags = spanContext.traceFlags?.toString(16).padStart(2, '0') ?? '01';
  return `${version}-${spanContext.traceId}-${spanContext.spanId}-${flags}`;
}

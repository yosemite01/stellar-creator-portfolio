/**
 * Next.js startup hook (runs once per server process).
 *
 * - Registers the domain-event listeners in server/api/listeners.ts, so that
 *   `emitEvent('BountyCreated', …)` actually triggers creator matching.
 * - Starts OpenTelemetry only when an exporter is configured
 *   (OTEL_EXPORTER_OTLP_ENDPOINT) or OTEL_ENABLED=true. This avoids exporting
 *   to a localhost collector that doesn't exist.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || process.env.OTEL_ENABLED === 'true') {
    const { initializeTracing } = await import('./server/services/tracing');
    initializeTracing();
  }

  await import('./server/api/listeners');
}

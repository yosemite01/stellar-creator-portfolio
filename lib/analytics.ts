import { z } from 'zod';

/**
 * Schema for a single Web Vitals metric payload posted to
 * `/api/analytics/vitals`.
 *
 * Client-supplied values are validated at the boundary and never trusted
 * blindly: metric names are constrained to the known Web Vitals set and
 * numeric values must be finite and non-negative.
 */
export const webVitalSchema = z.object({
  name: z.enum(['CLS', 'FCP', 'FID', 'INP', 'LCP', 'TTFB']),
  value: z.number().finite().nonnegative(),
  rating: z.enum(['good', 'needs-improvement', 'poor']).optional(),
  id: z.string().min(1).max(128).optional(),
  navigationType: z.string().max(64).optional(),
  url: z.string().max(2048).optional(),
});

export type WebVital = z.infer<typeof webVitalSchema>;

/**
 * Upper bounds (in milliseconds, or unitless for CLS) above which a metric
 * value is considered an outlier and dropped before recording analytics.
 *
 * These are intentionally generous — well beyond the "poor" thresholds — so
 * that legitimate slow sessions are still captured while obviously bogus
 * values (e.g. clock skew, tampered payloads) are discarded.
 */
export const WEB_VITAL_OUTLIER_THRESHOLDS: Record<WebVital['name'], number> = {
  CLS: 10,
  FCP: 60_000,
  FID: 60_000,
  INP: 60_000,
  LCP: 120_000,
  TTFB: 120_000,
};

/**
 * Returns true when the metric value exceeds the outlier threshold for its
 * metric name and should therefore be dropped.
 */
export function isOutlierVital(vital: WebVital): boolean {
  const threshold = WEB_VITAL_OUTLIER_THRESHOLDS[vital.name];
  return vital.value > threshold;
}

/**
 * Validates and filters an incoming vitals payload.
 *
 * Returns the accepted (non-outlier) vitals, or `null` when the payload is
 * invalid. Outliers are silently dropped so they never pollute analytics.
 */
export function parseVitalsPayload(input: unknown): WebVital[] | null {
  const parsed = webVitalSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }
  return isOutlierVital(parsed.data) ? [] : [parsed.data];
}

// @route-auth: public
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';

const VitalSchema = z.object({
  name: z.enum(['LCP', 'INP', 'CLS', 'FCP', 'TTFB']),
  value: z.number().finite().nonnegative(),
  rating: z.enum(['good', 'needs-improvement', 'poor']).optional(),
  id: z.string().max(128),
  route: z.string().startsWith('/').max(256),
});

// Upper bounds (ms for timing metrics, unitless for CLS) used to drop
// implausible outliers before they pollute the p75 aggregation.
const MAX_VITAL_VALUE: Record<z.infer<typeof VitalSchema>['name'], number> = {
  LCP: 60_000,
  INP: 60_000,
  FCP: 60_000,
  TTFB: 60_000,
  CLS: 10,
};

/**
 * POST /api/analytics/vitals
 *
 * Receives real-user Core Web Vitals from WebVitalsReporter. Payloads are
 * validated, rate limited, and emitted as structured logs for the log
 * pipeline to aggregate per route (p75) against the Lighthouse budgets.
 */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { limit: 60, windowMs: 60_000, key: 'analytics-vitals' });
  if (limited) return limited;

  let json: unknown;
  try {
    json = JSON.parse(await req.text());
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = VitalSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid metric' }, { status: 400 });
  }

  const { name, value } = parsed.data;
  if (value > MAX_VITAL_VALUE[name]) {
    return new NextResponse(null, { status: 204 });
  }

  const route = parsed.data.route.split('?')[0];
  console.info(JSON.stringify({ type: 'web-vital', ...parsed.data, route }));
  return new NextResponse(null, { status: 204 });
}

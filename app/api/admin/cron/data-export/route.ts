// @route-auth: cron
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { runDataExportMaintenance } from '@/lib/data-export-job';

/**
 * POST /api/admin/cron/data-export (#1919)
 *
 * Retries data export jobs left PENDING or stuck PROCESSING and deletes
 * archives whose download link has expired. Trigger every few minutes.
 *
 * Authorization: X-Cron-Secret header (constant-time compared).
 */
export async function POST(req: NextRequest) {
  const provided = req.headers.get('x-cron-secret');
  const expected = process.env.CRON_SECRET;
  const authorized = (() => {
    if (!expected || !provided) return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  })();
  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized: Invalid or missing cron secret' }, { status: 401 });
  }

  try {
    const result = await runDataExportMaintenance();
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error('[cron] data-export maintenance failed', err);
    return NextResponse.json({ success: false, error: 'Data export maintenance failed' }, { status: 500 });
  }
}

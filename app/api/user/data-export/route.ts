// @route-auth: session
import { NextRequest, NextResponse, after } from 'next/server';
import { getServerSession } from '@/lib/auth/auth';
import { prisma } from '@/lib/prisma';
import {
  enqueueDataExport,
  getLatestDataExport,
  processDataExportJob,
} from '@/lib/data-export-job';

/**
 * /api/user/data-export — GDPR/CCPA right-to-access (#811, #1539).
 *
 * Issue #1919: exports run as an async job so large accounts no longer hit
 * the HTTP timeout.
 *
 *   POST  enqueue an export (202). The archive is written to private object
 *         storage and the user is emailed a signed link that expires after
 *         24 hours. A second request while one is in flight re-uses it.
 *   GET   status of the latest export; includes `downloadUrl` while the
 *         link is valid.
 */

async function currentUserId(): Promise<string | null> {
  const session = await getServerSession();
  if (!session?.user?.email) return null;
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  });
  return user?.id ?? null;
}

export async function POST(req: NextRequest) {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const job = await enqueueDataExport(userId, req.headers.get('x-forwarded-for'));

  if (!job.reused) {
    // Run after the response is sent; the cron route retries on failure.
    after(async () => {
      try {
        await processDataExportJob(job.id);
      } catch (err) {
        console.error('[data-export] background processing failed', job.id, err);
      }
    });
  }

  return NextResponse.json(
    {
      jobId: job.id,
      status: job.status,
      message: 'Your export is being prepared. We will email you a download link when it is ready.',
    },
    { status: 202, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function GET() {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const latest = await getLatestDataExport(userId);
  if (!latest) {
    return NextResponse.json({ error: 'No export requested' }, { status: 404 });
  }
  return NextResponse.json(latest, { headers: { 'Cache-Control': 'no-store' } });
}

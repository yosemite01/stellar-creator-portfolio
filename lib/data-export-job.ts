/**
 * Asynchronous GDPR data export (#1919).
 *
 * Exporting inline from the request handler timed out for large accounts.
 * The request now only enqueues a `DataExportJob`; the job builds the
 * archive, stores it in private object storage, emails the user an
 * expiring signed download link and writes audit log entries.
 *
 * Processing is kicked off right after the response (`after()`), and the
 * cron route `/api/admin/cron/data-export` re-drives anything left PENDING
 * or stuck PROCESSING (e.g. the instance was recycled) and expires old
 * archives.
 */

import { prisma } from '@/lib/prisma';
import { uploadObject, getDownloadUrl, deleteObject } from '@/lib/storage/s3';
import { sendMail } from '@/lib/email';

/** Download links (and archives) live for 24 hours. */
export const DATA_EXPORT_LINK_TTL_SECONDS = 24 * 60 * 60;
/** A PROCESSING job older than this is assumed dead and retried. */
export const DATA_EXPORT_STALE_MS = 15 * 60 * 1000;
export const DATA_EXPORT_MAX_ATTEMPTS = 3;

export type DataExportStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'EXPIRED';

export interface DataExportJobView {
  id: string;
  status: DataExportStatus;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string | null;
  downloadUrl?: string;
  error?: string;
}

export function dataExportStorageKey(userId: string, jobId: string): string {
  return `data-exports/${userId}/${jobId}.json`;
}

/**
 * Enqueue an export for `userId`. Re-uses an in-flight job instead of
 * creating duplicates when the user clicks twice.
 */
export async function enqueueDataExport(userId: string, ip: string | null): Promise<{ id: string; status: DataExportStatus; reused: boolean }> {
  const inflight = await prisma.dataExportJob.findFirst({
    where: { userId, status: { in: ['PENDING', 'PROCESSING'] } },
    orderBy: { createdAt: 'desc' },
  });
  if (inflight) return { id: inflight.id, status: inflight.status as DataExportStatus, reused: true };

  const job = await prisma.dataExportJob.create({ data: { userId } });
  await prisma.auditLog.create({
    data: {
      userId,
      action: 'GDPR_DATA_EXPORT_REQUESTED',
      resource: 'user',
      resourceId: userId,
      httpMethod: 'POST',
      payload: { jobId: job.id, requestedAt: new Date().toISOString(), ip: ip ?? 'unknown' },
    },
  });
  return { id: job.id, status: 'PENDING', reused: false };
}

/** Builds the JSON archive for a user (same content as the former inline export). */
export async function buildArchive(userId: string): Promise<Record<string, unknown> | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      creatorProfile: true,
      clientProfile: true,
      bounties: true,
      applications: true,
      notifications: true,
      messagesSent: true,
      kycSubmission: true,
      auditLogs: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!user) return null;

  const reviews = await prisma.review.findMany({
    where: { OR: [{ reviewerId: user.id }, { creatorId: user.id }] },
  });

  return {
    exportedAt: new Date().toISOString(),
    profile: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      creatorProfile: user.creatorProfile,
      clientProfile: user.clientProfile,
    },
    bounties: user.bounties,
    applications: user.applications,
    // Message bodies are end-to-end encrypted; export metadata only.
    messages: user.messagesSent.map((m) => ({
      id: m.id, threadId: m.threadId, senderId: m.senderId, recipientId: m.recipientId,
      status: m.status, createdAt: m.createdAt,
    })),
    reviews: reviews.map((r) => ({
      id: r.id, bountyId: r.bountyId, reviewerId: r.reviewerId, creatorId: r.creatorId,
      rating: r.rating, title: r.title, body: r.body, createdAt: r.createdAt,
    })),
    notifications: user.notifications.map((n) => ({
      id: n.id, title: n.title, body: n.body, type: n.type,
      createdAt: n.createdAt, readAt: n.readAt,
    })),
    kycSubmission: user.kycSubmission
      ? {
          id: user.kycSubmission.id,
          status: user.kycSubmission.status,
          documentType: user.kycSubmission.documentType,
          uploadedAt: user.kycSubmission.uploadedAt,
          reviewedAt: user.kycSubmission.adminReviewedAt,
        }
      : null,
    auditLogs: user.auditLogs,
  };
}

/**
 * Process one job. Claims it atomically (PENDING, or PROCESSING but stale),
 * so concurrent runners never double-process. Returns the final status, or
 * null when the job could not be claimed.
 */
export async function processDataExportJob(jobId: string, now: Date = new Date()): Promise<DataExportStatus | null> {
  const staleBefore = new Date(now.getTime() - DATA_EXPORT_STALE_MS);
  const claimed = await prisma.dataExportJob.updateMany({
    where: {
      id: jobId,
      attempts: { lt: DATA_EXPORT_MAX_ATTEMPTS },
      OR: [{ status: 'PENDING' }, { status: 'PROCESSING', startedAt: { lt: staleBefore } }],
    },
    data: { status: 'PROCESSING', startedAt: now, attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return null;

  const job = await prisma.dataExportJob.findUnique({
    where: { id: jobId },
    include: { user: { select: { id: true, email: true } } },
  });
  if (!job) return null;

  try {
    const archive = await buildArchive(job.userId);
    if (!archive) throw new Error('user not found');

    const body = JSON.stringify(archive, null, 2);
    const key = dataExportStorageKey(job.userId, job.id);
    await uploadObject({ key, body, contentType: 'application/json' });
    const downloadUrl = await getDownloadUrl(key, DATA_EXPORT_LINK_TTL_SECONDS);
    const expiresAt = new Date(now.getTime() + DATA_EXPORT_LINK_TTL_SECONDS * 1000);

    await prisma.dataExportJob.update({
      where: { id: job.id },
      data: {
        status: 'COMPLETED',
        storageKey: key,
        sizeBytes: Buffer.byteLength(body),
        expiresAt,
        completedAt: new Date(),
        error: null,
      },
    });

    if (job.user.email) {
      const mail = await sendMail({
        to: job.user.email,
        subject: 'Your data export is ready',
        text:
          `Your data export is ready to download:\n\n${downloadUrl}\n\n` +
          `This link expires at ${expiresAt.toUTCString()}. ` +
          'If you did not request this export, please contact support.',
      });
      if (!mail.ok) console.error('[data-export] email failed', job.id, mail.error);
    }

    await prisma.auditLog.create({
      data: {
        userId: job.userId,
        action: 'GDPR_DATA_EXPORT_COMPLETED',
        resource: 'user',
        resourceId: job.userId,
        payload: { jobId: job.id, sizeBytes: Buffer.byteLength(body), expiresAt: expiresAt.toISOString() },
      },
    });
    return 'COMPLETED';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const finalFailure = job.attempts >= DATA_EXPORT_MAX_ATTEMPTS;
    await prisma.dataExportJob.update({
      where: { id: job.id },
      // Non-final failures go back to PENDING so the cron retries them.
      data: { status: finalFailure ? 'FAILED' : 'PENDING', error: message },
    });
    await prisma.auditLog.create({
      data: {
        userId: job.userId,
        action: 'GDPR_DATA_EXPORT_FAILED',
        resource: 'user',
        resourceId: job.userId,
        status: 'FAILURE',
        errorMessage: message,
        payload: { jobId: job.id, attempt: job.attempts, final: finalFailure },
      },
    });
    return finalFailure ? 'FAILED' : 'PENDING';
  }
}

/** Cron entry point: retry pending/stale jobs and expire old archives. */
export async function runDataExportMaintenance(now: Date = new Date()): Promise<{ processed: number; expired: number }> {
  const staleBefore = new Date(now.getTime() - DATA_EXPORT_STALE_MS);
  const due = await prisma.dataExportJob.findMany({
    where: {
      attempts: { lt: DATA_EXPORT_MAX_ATTEMPTS },
      OR: [{ status: 'PENDING' }, { status: 'PROCESSING', startedAt: { lt: staleBefore } }],
    },
    orderBy: { createdAt: 'asc' },
    take: 20,
    select: { id: true },
  });
  let processed = 0;
  for (const { id } of due) {
    if (await processDataExportJob(id, now)) processed++;
  }

  const old = await prisma.dataExportJob.findMany({
    where: { status: 'COMPLETED', expiresAt: { lt: now } },
    select: { id: true, storageKey: true },
    take: 100,
  });
  let expired = 0;
  for (const job of old) {
    try {
      if (job.storageKey) await deleteObject(job.storageKey);
      await prisma.dataExportJob.update({ where: { id: job.id }, data: { status: 'EXPIRED', storageKey: null } });
      expired++;
    } catch (err) {
      console.error('[data-export] failed to expire archive', job.id, err);
    }
  }
  return { processed, expired };
}

/** Public view of the user's latest job, with a fresh signed URL if ready. */
export async function getLatestDataExport(userId: string, now: Date = new Date()): Promise<DataExportJobView | null> {
  const job = await prisma.dataExportJob.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } });
  if (!job) return null;
  const view: DataExportJobView = {
    id: job.id,
    status: job.status as DataExportStatus,
    createdAt: job.createdAt.toISOString(),
    completedAt: job.completedAt?.toISOString() ?? null,
    expiresAt: job.expiresAt?.toISOString() ?? null,
  };
  if (job.status === 'COMPLETED' && job.storageKey && job.expiresAt && job.expiresAt > now) {
    const remaining = Math.floor((job.expiresAt.getTime() - now.getTime()) / 1000);
    view.downloadUrl = await getDownloadUrl(job.storageKey, Math.max(remaining, 1));
  } else if (job.status === 'COMPLETED' && job.expiresAt && job.expiresAt <= now) {
    view.status = 'EXPIRED';
  }
  if (job.status === 'FAILED' && job.error) view.error = 'Export failed. Please request a new export.';
  return view;
}

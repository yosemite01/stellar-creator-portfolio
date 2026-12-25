// @route-auth: cron
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { deleteObject } from '@/lib/storage/s3';
import { logger } from '@/lib/logger';

/**
 * POST /api/admin/cron/kyc-cleanup
 *
 * GDPR compliance job for Issue #782: permanently deletes KYC submissions
 * (including encrypted PII) 90 days after upload, regardless of review
 * status. Should be triggered daily by an external cron service (e.g.
 * Vercel Crons, EasyCron).
 *
 * Retention policy: KYC documents are retained for 90 days after upload
 * (tracked via `expiresAt`). Once expired, the stored objects (documentKey
 * and documentImageKey) are deleted
 * first, then the DB row. The job is idempotent: if it fails midway, the
 * next run re-selects the same expired rows and tolerates objects that were
 * already removed from storage.
 *
 * Authorization: Requires valid cron secret in X-Cron-Secret header.
 */

/**
 * Delete a stored KYC object. Returns true when the object is gone (deleted
 * now or already absent), false on an unexpected failure. Uses the same
 * bucket/credentials as the upload path (lib/storage/s3).
 */
async function deleteStoredObject(key: string): Promise<boolean> {
  try {
    await deleteObject(key);
    return true;
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === 'NoSuchKey' || name === 'NotFound') return true;
    logger.error('KYC cleanup: storage delete failed', { key, err: String(error) });
    return false;
  }
}

export async function POST(req: NextRequest) {
  // Constant-time comparison (mirrors the fix in the corridor-aggregation
  // cron route): a plain !== comparison leaks timing information about how
  // many leading characters of a guess match, letting the secret be
  // recovered incrementally by a network-positioned attacker.
  const cronSecret = req.headers.get('x-cron-secret');
  const validSecret = process.env.CRON_SECRET;

  const authorized = (() => {
    if (!validSecret || !cronSecret) return false;
    try {
      const a = Buffer.from(cronSecret);
      const b = Buffer.from(validSecret);
      if (a.length !== b.length) return false;
      return crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  })();

  if (!authorized) {
    return NextResponse.json(
      { error: 'Unauthorized: Invalid or missing cron secret' },
      { status: 401 },
    );
  }

  try {
    // Select expired records first so we can delete their storage objects
    // before removing the DB rows. If the job dies midway, the rows remain
    // and the next run re-processes them (S3 deletes tolerate 404).
    const expired = await prisma.kYCSubmission.findMany({
      where: { expiresAt: { lte: new Date() } },
      select: { id: true, documentKey: true, documentImageKey: true },
    });

    let objectsDeleted = 0;
    let objectsFailed = 0;
    const deletableIds: string[] = [];

    for (const record of expired) {
      const keys = [record.documentKey, record.documentImageKey].filter(
        (k): k is string => typeof k === 'string' && k.length > 0,
      );
      let allGone = true;
      for (const key of keys) {
        if (await deleteStoredObject(key)) {
          objectsDeleted += 1;
        } else {
          objectsFailed += 1;
          allGone = false;
        }
      }
      // Keep the row when any object failed so a later run retries it.
      if (allGone) deletableIds.push(record.id);
    }

    let rowsDeleted = 0;
    if (deletableIds.length > 0) {
      const { count } = await prisma.kYCSubmission.deleteMany({
        where: { id: { in: deletableIds } },
      });
      rowsDeleted = count;
    }

    logger.info('KYC cleanup complete', {
      expired: expired.length,
      objectsDeleted,
      objectsFailed,
      rowsDeleted,
    });

    return NextResponse.json(
      {
        success: objectsFailed === 0,
        expired: expired.length,
        objectsDeleted,
        objectsFailed,
        rowsDeleted,
      },
      // Non-2xx on partial failure so the cron runner alerts.
      { status: objectsFailed === 0 ? 200 : 500 },
    );
  } catch (error) {
    logger.error('KYC cleanup cron job failed', { err: String(error) });
    return NextResponse.json(
      { error: 'Failed to clean up expired KYC submissions', details: String(error) },
      { status: 500 },
    );
  }
}

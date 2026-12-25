/**
 * Comprehensive upload security for KYC documents.
 *
 * Features:
 * - Quarantine bucket for initial uploads
 * - Malware scanning with clamd (CLAMD_HOST); fails closed in production
 * - Image re-encoding with metadata stripping
 * - Retention policy with scheduled deletion
 * - Access logging for audit trail
 *
 * Usage:
 *   import { uploadToQuarantine, promoteUpload } from '@/lib/storage/upload-security';
 *
 *   // Upload to quarantine
 *   const result = await uploadToQuarantine(fileBuffer, 'user123', 'document');
 *
 *   // After scanning, promote to final location
 *   await promoteUpload(result.key, 'user123', 'document');
 */

import { uploadObject as putObject, getObject, deleteObject } from './s3';
import { clamdOptionsFromEnv, scanWithClamd } from './clamd';
import { inspectUpload } from './upload-validation';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { createHash } from 'crypto';

// Configuration
const QUARANTINE_PREFIX = 'kyc/quarantine/';
const FINAL_PREFIX = 'kyc/documents/';
const MAX_FILE_SIZE_MB = parseInt(process.env.MAX_KYC_UPLOAD_MB || '10', 10);
const RETENTION_DAYS = parseInt(process.env.KYC_RETENTION_DAYS || '90', 10);

/**
 * Upload metadata for audit logging
 */
export interface UploadMetadata {
  userId: string;
  uploadId: string;
  originalFileName: string;
  contentType: string;
  fileSize: number;
  clientIp: string;
  userAgent: string;
  timestamp: Date;
}

/**
 * Upload result with quarantine information
 */
export interface UploadResult {
  uploadId: string;
  quarantineKey: string;
  uploadMetadata: UploadMetadata;
  requiresScan: boolean;
}

/**
 * Promotion result with final location
 */
export interface PromotionResult {
  uploadId: string;
  finalKey: string;
  finalUrl: string;
}

/**
 * Scan result from malware scanner
 */
export interface ScanResult {
  status: 'clean' | 'malware' | 'error';
  scanner: string;
  scanTimestamp: Date;
  details?: string;
}

/**
 * Upload to quarantine bucket with metadata
 */
export async function uploadToQuarantine(
  body: Buffer | Uint8Array | string,
  userId: string,
  originalFileName: string,
  contentType: string,
  clientIp: string,
  userAgent: string,
): Promise<UploadResult> {
  const size = Buffer.isBuffer(body) ? body.length : (typeof body === 'string' ? Buffer.byteLength(body) : body.byteLength);
  if (size > MAX_FILE_SIZE_MB * 1024 * 1024) {
    throw new Error(`KYC upload exceeds the ${MAX_FILE_SIZE_MB} MB limit`);
  }

  const uploadId = randomUUID();
  // The client-supplied name must not be able to change the object key path.
  const safeFileName =
    originalFileName.split(/[\\/]/).pop()?.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '') || 'upload';
  const quarantineKey = `${QUARANTINE_PREFIX}${userId}/${uploadId}/${safeFileName}`;

  // Calculate file hash for audit
  const hash = createHash('sha256').update(Buffer.isBuffer(body) ? body : Buffer.from(body)).digest('hex');

  // Record upload metadata
  const metadata: UploadMetadata = {
    userId,
    uploadId,
    originalFileName,
    contentType,
    fileSize: size,
    clientIp,
    userAgent,
    timestamp: new Date(),
  };

  // Log upload to database for audit trail
  await prisma.auditLog.create({
    data: {
      userId,
      resource: 'kyc_upload',
      action: 'initiated',
      resourceId: uploadId,
      payload: {
        fileName: originalFileName,
        fileSize: metadata.fileSize,
        contentType,
        clientIp,
        userAgent,
      },
      httpMethod: 'POST',
      requestPath: '/api/kyc/submit',
      status: 'SUCCESS',
      ipHash: createHash('sha256').update(clientIp).digest('hex'),
      userAgent: userAgent,
    },
  });

  // Upload to quarantine bucket
  try {
    await putObject({
      key: quarantineKey,
      body,
      contentType,
      metadata: {
        uploadId,
        userId,
        originalFileName,
        fileType: contentType,
        fileSize: metadata.fileSize.toString(),
        clientIp,
        userAgent,
        uploadedAt: metadata.timestamp.toISOString(),
        fileHash: hash,
      },
    });

    return {
      uploadId,
      quarantineKey,
      uploadMetadata: metadata,
      requiresScan: true,
    };
  } catch (error) {
    // Log failure
    await prisma.auditLog.create({
      data: {
        userId,
        resource: 'kyc_upload',
        action: 'failed',
        resourceId: uploadId,
        payload: {
          fileName: originalFileName,
          error: (error instanceof Error ? error.message : String(error)),
        },
        httpMethod: 'POST',
        requestPath: '/api/kyc/submit',
        status: 'FAILURE',
        errorMessage: (error instanceof Error ? error.message : String(error)),
      },
    });

    throw new Error(`Failed to upload to quarantine: ${(error instanceof Error ? error.message : String(error))}`);
  }
}

/**
 * Promote upload from quarantine to final location
 * (After malware scan passes)
 */
export async function promoteUpload(
  quarantineKey: string,
  userId: string,
  uploadId: string,
  newFileName?: string,
): Promise<PromotionResult> {
  try {
    // Get object from quarantine
    const object = await getObject(quarantineKey);

    // Generate new key in final location
    const finalKey = `${FINAL_PREFIX}${userId}/${uploadId}/${newFileName || 'document.pdf'}`;

    // Copy to final location
    await putObject({
      key: finalKey,
      body: object.body,
      contentType: object.contentType,
      metadata: {
        ...object.metadata,
        promotedAt: new Date().toISOString(),
        promotedBy: userId,
        originalKey: quarantineKey,
      },
    });

    // Update audit log
    await prisma.auditLog.create({
      data: {
        userId,
        resource: 'kyc_upload',
        action: 'promoted',
        resourceId: uploadId,
        payload: {
          originalKey: quarantineKey,
          finalKey,
          promotedAt: new Date().toISOString(),
        },
        httpMethod: 'POST',
        requestPath: '/api/kyc/promote',
        status: 'SUCCESS',
      },
    });

    return {
      uploadId,
      finalKey,
      finalUrl: '', // Would generate signed URL here
    };
  } catch (error) {
    throw new Error(`Failed to promote upload: ${(error instanceof Error ? error.message : String(error))}`);
  }
}

/**
 * Schedule automatic deletion of old uploads
 */
export async function scheduleDeletion(
  uploadId: string,
  userId: string,
  expiresAt: Date,
): Promise<void> {
  // Schedule background job for deletion
  await prisma.auditLog.create({
    data: {
      userId,
      resource: 'kyc_upload',
      action: 'scheduled_deletion',
      resourceId: uploadId,
      payload: {
        expiresAt: expiresAt.toISOString(),
        retentionDays: RETENTION_DAYS,
      },
      httpMethod: 'POST',
      requestPath: '/api/kyc/submit',
      status: 'SUCCESS',
    },
  });
}

/**
 * Scan bytes for malware. Uses clamd when CLAMD_HOST is set. Without a
 * scanner, production fails closed (status 'error'); development and tests
 * skip the scan and say so in `scanner`.
 */
export async function scanForMalware(
  bytes: Uint8Array,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ScanResult> {
  const scanTimestamp = new Date();
  const clamd = clamdOptionsFromEnv(env);
  if (clamd) {
    const verdict = await scanWithClamd(bytes, clamd);
    if (verdict.status === 'clean') return { status: 'clean', scanner: 'clamd', scanTimestamp };
    if (verdict.status === 'malware') {
      return { status: 'malware', scanner: 'clamd', scanTimestamp, details: verdict.signature };
    }
    return { status: 'error', scanner: 'clamd', scanTimestamp, details: verdict.details };
  }
  if (env.NODE_ENV === 'production') {
    return {
      status: 'error',
      scanner: 'none',
      scanTimestamp,
      details: 'CLAMD_HOST is not configured; refusing to accept unscanned uploads',
    };
  }
  return { status: 'clean', scanner: 'none (scan skipped outside production)', scanTimestamp };
}

export type StoreKycDocumentResult =
  | { ok: true; key: string; uploadId: string; scanner: string }
  | { ok: false; status: number; error: string };

/**
 * Full KYC document pipeline: content checks and re-encoding
 * (inspectUpload), malware scan, quarantine upload, promotion to the final
 * prefix, and scheduled deletion at the retention date.
 */
export async function storeKycDocument(input: {
  userId: string;
  bytes: Uint8Array;
  contentType: string;
  clientIp: string;
  userAgent: string;
  expiresAt: Date;
}): Promise<StoreKycDocumentResult> {
  const check = await inspectUpload(input.bytes, input.contentType);
  if (!check.ok) return { ok: false, status: check.status, error: check.error };

  const scan = await scanForMalware(check.body);
  if (scan.status === 'malware') {
    return { ok: false, status: 422, error: 'Document rejected by malware scan' };
  }
  if (scan.status !== 'clean') {
    console.error(`[kyc-upload] scan unavailable: ${(scan.details ?? '').replace(/[\r\n]/g, ' ')}`);
    return { ok: false, status: 503, error: 'Document scanning is unavailable, please try again later' };
  }

  const extension = check.type.split('/')[1] ?? 'bin';
  const uploaded = await uploadToQuarantine(
    check.body,
    input.userId,
    `document.${extension}`,
    check.type,
    input.clientIp,
    input.userAgent,
  );
  const promoted = await promoteUpload(
    uploaded.quarantineKey,
    input.userId,
    uploaded.uploadId,
    `document.${extension}`,
  );
  await deleteFile(uploaded.quarantineKey);
  await scheduleDeletion(uploaded.uploadId, input.userId, input.expiresAt);
  return { ok: true, key: promoted.finalKey, uploadId: uploaded.uploadId, scanner: scan.scanner };
}
/**
 * Delete file from S3
 */
export async function deleteFile(key: string): Promise<void> {
  try {
    await deleteObject(key);
  } catch (error) {
    console.error(`Failed to delete file ${key}:`, (error instanceof Error ? error.message : String(error)));
  }
}

/**
 * Background job to delete expired uploads
 */
export async function cleanupExpiredUploads(): Promise<void> {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - RETENTION_DAYS);

  // Find uploads older than retention period
  const expiredUploads = await prisma.auditLog.findMany({
    where: {
      resource: 'kyc_upload',
      status: 'SUCCESS',
      action: 'promoted',
      createdAt: { lt: cutoffDate },
    },
    select: {
      resourceId: true,
      payload: true,
      userId: true,
    },
  });

  for (const upload of expiredUploads) {
    try {
      // Extract finalKey from payload
      const finalKey = (upload.payload as any)?.finalKey;
      if (finalKey) {
        await deleteFile(finalKey);
      }

      // Log deletion
      await prisma.auditLog.create({
        data: {
          userId: upload.userId,
          resource: 'kyc_upload',
          action: 'deleted_expired',
          resourceId: upload.resourceId,
          payload: {
            finalKey,
            deletedAt: new Date().toISOString(),
            retentionDays: RETENTION_DAYS,
          },
          httpMethod: 'POST',
          requestPath: '/api/kyc/cleanup',
          status: 'SUCCESS',
        },
      });
    } catch (error) {
      console.error(`Failed to cleanup upload ${upload.resourceId}:`, (error instanceof Error ? error.message : String(error)));
    }
  }
}

/**
 * Get upload access log for audit
 */
export async function getUploadAccessLog(
  uploadId: string,
  userId: string,
): Promise<any[]> {
  return prisma.auditLog.findMany({
    where: {
      OR: [
        { resourceId: uploadId },
        { payload: { path: ['uploadId'], equals: uploadId } },
      ],
      userId,
    },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Async data export job (#1919).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    dataExportJob: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    user: { findUnique: vi.fn() },
    review: { findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));
vi.mock('@/lib/storage/s3', () => ({
  uploadObject: vi.fn(async ({ key }: { key: string }) => ({ key, signedUrl: 'x' })),
  getDownloadUrl: vi.fn(async (key: string) => `https://signed.example/${key}`),
  deleteObject: vi.fn(),
}));
vi.mock('@/lib/email', () => ({ sendMail: vi.fn(async () => ({ ok: true })) }));

import { prisma } from '@/lib/prisma';
import { uploadObject, getDownloadUrl, deleteObject } from '@/lib/storage/s3';
import { sendMail } from '@/lib/email';
import {
  enqueueDataExport,
  processDataExportJob,
  runDataExportMaintenance,
  DATA_EXPORT_LINK_TTL_SECONDS,
} from '@/lib/data-export-job';

const p = prisma as unknown as {
  dataExportJob: Record<string, ReturnType<typeof vi.fn>>;
  user: { findUnique: ReturnType<typeof vi.fn> };
  review: { findMany: ReturnType<typeof vi.fn> };
  auditLog: { create: ReturnType<typeof vi.fn> };
};

const bigUser = {
  id: 'u1', name: 'Ada', email: 'ada@example.com', role: 'USER',
  createdAt: new Date(), updatedAt: new Date(),
  creatorProfile: null, clientProfile: null,
  bounties: Array.from({ length: 5000 }, (_, i) => ({ id: `b${i}`, title: 'x'.repeat(200) })),
  applications: [], notifications: [], messagesSent: [], kycSubmission: null, auditLogs: [],
};

describe('data export job', () => {
  beforeEach(() => vi.clearAllMocks());

  it('enqueues a job and audits the request', async () => {
    p.dataExportJob.findFirst.mockResolvedValue(null);
    p.dataExportJob.create.mockResolvedValue({ id: 'job1' });
    const res = await enqueueDataExport('u1', '1.2.3.4');
    expect(res).toEqual({ id: 'job1', status: 'PENDING', reused: false });
    expect(p.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'GDPR_DATA_EXPORT_REQUESTED' }) }),
    );
  });

  it('re-uses an in-flight job', async () => {
    p.dataExportJob.findFirst.mockResolvedValue({ id: 'job0', status: 'PROCESSING' });
    const res = await enqueueDataExport('u1', null);
    expect(res.reused).toBe(true);
    expect(p.dataExportJob.create).not.toHaveBeenCalled();
  });

  it('large export completes via job: stored, emailed with expiring link, audited', async () => {
    p.dataExportJob.updateMany.mockResolvedValue({ count: 1 });
    p.dataExportJob.findUnique.mockResolvedValue({
      id: 'job1', userId: 'u1', attempts: 1, user: { id: 'u1', email: 'ada@example.com' },
    });
    p.user.findUnique.mockResolvedValue(bigUser);
    p.review.findMany.mockResolvedValue([]);

    const status = await processDataExportJob('job1', new Date('2026-01-01T00:00:00Z'));

    expect(status).toBe('COMPLETED');
    expect(uploadObject).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'data-exports/u1/job1.json', contentType: 'application/json' }),
    );
    expect(getDownloadUrl).toHaveBeenCalledWith('data-exports/u1/job1.json', DATA_EXPORT_LINK_TTL_SECONDS);
    expect(p.dataExportJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'COMPLETED', expiresAt: new Date('2026-01-02T00:00:00Z') }),
      }),
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'ada@example.com', text: expect.stringContaining('https://signed.example/') }),
    );
    expect(p.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'GDPR_DATA_EXPORT_COMPLETED' }) }),
    );
  });

  it('does nothing when the job cannot be claimed', async () => {
    p.dataExportJob.updateMany.mockResolvedValue({ count: 0 });
    expect(await processDataExportJob('job1')).toBeNull();
    expect(uploadObject).not.toHaveBeenCalled();
  });

  it('returns a failed attempt to PENDING for retry', async () => {
    p.dataExportJob.updateMany.mockResolvedValue({ count: 1 });
    p.dataExportJob.findUnique.mockResolvedValue({
      id: 'job1', userId: 'u1', attempts: 1, user: { id: 'u1', email: 'a@b.c' },
    });
    p.user.findUnique.mockResolvedValue(bigUser);
    p.review.findMany.mockResolvedValue([]);
    vi.mocked(uploadObject).mockRejectedValueOnce(new Error('s3 down'));
    expect(await processDataExportJob('job1')).toBe('PENDING');
    expect(p.dataExportJob.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'PENDING', error: 's3 down' }) }),
    );
  });

  it('expires old archives', async () => {
    p.dataExportJob.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'old', storageKey: 'data-exports/u1/old.json' }]);
    const res = await runDataExportMaintenance();
    expect(deleteObject).toHaveBeenCalledWith('data-exports/u1/old.json');
    expect(res).toEqual({ processed: 0, expired: 1 });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockSend = vi.fn();
const mockPrisma = {
  kYCSubmission: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
  },
};

// Storage layer: record each delete the way an S3 DeleteObjectCommand would.
vi.mock('@/lib/storage/s3', () => ({
  deleteObject: (key: string) => mockSend({ input: { Bucket: process.env.S3_BUCKET, Key: key } }),
}));

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

const CRON_SECRET = 'test-cron-secret';

function makeRequest(secret?: string) {
  return new Request('http://localhost/api/admin/cron/kyc-cleanup', {
    method: 'POST',
    headers: secret ? { 'X-Cron-Secret': secret } : {},
  });
}

describe('POST /api/admin/cron/kyc-cleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = CRON_SECRET;
    process.env.S3_BUCKET = 'kyc-bucket';
    mockSend.mockResolvedValue({});
  });

  it('rejects requests without a valid cron secret', async () => {
    const { POST } = await import('@/app/api/admin/cron/kyc-cleanup/route');
    const res = await POST(makeRequest('wrong-secret'));
    expect(res.status).toBe(401);
    expect(mockPrisma.kYCSubmission.findMany).not.toHaveBeenCalled();
  });

  it('deletes S3 objects for expired KYC records before deleting DB rows', async () => {
    mockPrisma.kYCSubmission.findMany.mockResolvedValue([
      { id: 'kyc_1', documentKey: 'kyc/kyc_1.pdf' },
      { id: 'kyc_2', documentKey: 'kyc/kyc_2.pdf' },
    ]);
    mockPrisma.kYCSubmission.deleteMany.mockResolvedValue({ count: 2 });

    const { POST } = await import('@/app/api/admin/cron/kyc-cleanup/route');
    const res = await POST(makeRequest(CRON_SECRET));

    expect(res.status).toBe(200);
    expect(mockSend).toHaveBeenCalledTimes(2);
    const deletedKeys = mockSend.mock.calls.map((c) => c[0].input.Key);
    expect(deletedKeys).toEqual(['kyc/kyc_1.pdf', 'kyc/kyc_2.pdf']);
    expect(mockPrisma.kYCSubmission.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['kyc_1', 'kyc_2'] } },
    });
  });

  it('is idempotent when an S3 object is already deleted', async () => {
    mockPrisma.kYCSubmission.findMany.mockResolvedValue([
      { id: 'kyc_1', documentKey: 'kyc/kyc_1.pdf' },
    ]);
    mockPrisma.kYCSubmission.deleteMany.mockResolvedValue({ count: 1 });
    mockSend.mockRejectedValueOnce(
      Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' }),
    );

    const { POST } = await import('@/app/api/admin/cron/kyc-cleanup/route');
    const res = await POST(makeRequest(CRON_SECRET));

    expect(res.status).toBe(200);
    expect(mockPrisma.kYCSubmission.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['kyc_1'] } },
    });
  });

  it('does not delete DB rows when an S3 deletion fails unexpectedly', async () => {
    mockPrisma.kYCSubmission.findMany.mockResolvedValue([
      { id: 'kyc_1', documentKey: 'kyc/kyc_1.pdf' },
    ]);
    mockSend.mockRejectedValueOnce(new Error('AccessDenied'));

    const { POST } = await import('@/app/api/admin/cron/kyc-cleanup/route');
    const res = await POST(makeRequest(CRON_SECRET));

    expect(res.status).toBe(500);
    expect(mockPrisma.kYCSubmission.deleteMany).not.toHaveBeenCalled();
  });

  it('also deletes the uploaded document image', async () => {
    mockPrisma.kYCSubmission.findMany.mockResolvedValue([
      { id: 'kyc_1', documentKey: null, documentImageKey: 'kyc/documents/u/1/document.png' },
    ]);
    mockPrisma.kYCSubmission.deleteMany.mockResolvedValue({ count: 1 });

    const { POST } = await import('@/app/api/admin/cron/kyc-cleanup/route');
    const res = await POST(makeRequest(CRON_SECRET));

    expect(res.status).toBe(200);
    expect(mockSend.mock.calls.map((c) => c[0].input.Key)).toEqual(['kyc/documents/u/1/document.png']);
  });

  it('returns zero counts when nothing is expired', async () => {
    mockPrisma.kYCSubmission.findMany.mockResolvedValue([]);

    const { POST } = await import('@/app/api/admin/cron/kyc-cleanup/route');
    const res = await POST(makeRequest(CRON_SECRET));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mockSend).not.toHaveBeenCalled();
    expect(body).toMatchObject({ objectsDeleted: 0, rowsDeleted: 0 });
  });
});

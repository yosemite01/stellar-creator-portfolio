import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '../route';

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    kYCSubmission: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
  },
}));

const decryptFieldWithEnvelope = vi.hoisted(() => vi.fn(async () => 'Decrypted Jane Doe'));
vi.mock('@/lib/kyc-envelope-encryption', () => ({ decryptFieldWithEnvelope }));

import { getServerSession } from 'next-auth';
import { prisma } from '@/lib/prisma';

describe('GET /api/admin/kyc', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('401s when unauthenticated', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const req = new NextRequest('http://localhost:3000/api/admin/kyc');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('403s for a non-admin', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: 'u2', role: 'CREATOR' } });
    const req = new NextRequest('http://localhost:3000/api/admin/kyc');
    const res = await GET(req);
    expect(res.status).toBe(403);
    expect(prisma.kYCSubmission.findMany).not.toHaveBeenCalled();
  });

  it('returns decrypted KYC submissions for admin', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: 'admin-1', role: 'ADMIN' },
    });
    (prisma.kYCSubmission.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: 'kyc-1',
        userId: 'u1',
        documentType: 'passport',
        status: 'PENDING',
        encryptedName: 'enc-name',
        user: { email: 'user@example.com' },
      },
    ]);
    (prisma.kYCSubmission.count as ReturnType<typeof vi.fn>).mockResolvedValue(1);

    const req = new NextRequest('http://localhost:3000/api/admin/kyc?status=pending');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.submissions).toHaveLength(1);
    expect(data.submissions[0].name).toBe('Decrypted Jane Doe');
    expect(decryptFieldWithEnvelope).toHaveBeenCalledWith('enc-name', 'u1', 'name');
  });
});

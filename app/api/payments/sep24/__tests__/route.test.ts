import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST, GET } from '../route';
import { createSep24Transaction } from '@/lib/stellar/sep24-service';

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(),
}));

vi.mock('@/lib/stellar/sep24-service', () => ({
  createSep24Transaction: vi.fn(),
}));

const mockPrisma = vi.hoisted(() => ({
  sep24Transaction: { findMany: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

const MOCK_TRANSFER_SERVER = vi.hoisted(() => 'https://testanchor.stellar.org/sep24');

vi.mock('@/lib/stellar/sep24', () => ({
  discoverTransferServer: vi.fn().mockResolvedValue(MOCK_TRANSFER_SERVER),
  startInteractiveFlow: vi.fn().mockResolvedValue({
    id: 'anchor-tx-123',
    url: 'https://anchor.example.com/interactive?tx=123',
    type: 'interactive_customer_info_needed',
  }),
  Sep24Error: class Sep24Error extends Error {
    constructor(message: string, status?: number) {
      super(message);
      this.name = 'Sep24Error';
    }
  },
}));

import { getServerSession } from 'next-auth';

describe('POST /api/payments/sep24', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('401s when there is no authenticated session', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const req = new NextRequest('http://localhost:3000/api/payments/sep24', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('400s when body is invalid JSON', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: 'user-1' },
    });
    const req = new NextRequest('http://localhost:3000/api/payments/sep24', {
      method: 'POST',
      body: 'invalid-json',
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it('400s when schema validation fails', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: 'user-1' },
    });
    const req = new NextRequest('http://localhost:3000/api/payments/sep24', {
      method: 'POST',
      body: JSON.stringify({ invalid: true }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe('Validation failed');
  });

  it('503s when no anchor domain is configured', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: 'user-1' },
    });
    delete process.env.SEP24_ANCHOR_DOMAIN;

    const req = new NextRequest('http://localhost:3000/api/payments/sep24', {
      method: 'POST',
      body: JSON.stringify({
        recipientAddress: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
        amount: 100,
        description: 'Test deposit',
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(503);
    const data = await res.json();
    expect(data.error).toContain('No SEP-24 anchor is configured');
  });

  it('persists transaction to database on success', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: 'user-1' },
    });
    process.env.SEP24_ANCHOR_DOMAIN = 'testanchor.stellar.org';
    process.env.SEP24_AUTH_TOKEN = 'mock-jwt';

    

    (createSep24Transaction as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'db-tx-456',
      userId: 'user-1',
      anchorId: 'anchor-tx-123',
      status: 'pending_user_transfer_start',
    });

    const req = new NextRequest('http://localhost:3000/api/payments/sep24', {
      method: 'POST',
      body: JSON.stringify({
        recipientAddress: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
        amount: 100,
        description: 'Test deposit',
        memo: 'test',
      }),
    });
    
    const res = await POST(req);
    expect(res.status).toBe(200);
    
    const data = await res.json();
    expect(data).toEqual({
      id: 'anchor-tx-123',
      url: 'https://anchor.example.com/interactive?tx=123',
    });
    
    expect(createSep24Transaction).toHaveBeenCalledWith(
      mockPrisma,
      expect.objectContaining({
        userId: 'user-1',
        anchorId: 'anchor-tx-123',
        transferServer: MOCK_TRANSFER_SERVER,
        kind: 'deposit',
        assetCode: 'USDC',
      }),
    );
  });
});

describe('GET /api/payments/sep24', () => {
  it('401s when not authenticated', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const req = new NextRequest('http://localhost:3000/api/payments/sep24', {
      method: 'GET',
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('lists user transactions', async () => {
    (getServerSession as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: 'user-1' },
    });

    mockPrisma.sep24Transaction.findMany.mockResolvedValue([
      {
        id: 'tx-1',
        userId: 'user-1',
        anchorId: 'anchor-tx-1',
        status: 'completed',
        statusHistory: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const req = new NextRequest('http://localhost:3000/api/payments/sep24', {
      method: 'GET',
    });
    
    const res = await GET(req);
    expect(res.status).toBe(200);
    
    const data = await res.json();
    expect(data.transactions).toHaveLength(1);
    expect(data.meta).toEqual({
      limit: 20,
      offset: 0,
      count: 1,
    });
    expect(mockPrisma.sep24Transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1' }, take: 20, skip: 0 }),
    );
  });
});
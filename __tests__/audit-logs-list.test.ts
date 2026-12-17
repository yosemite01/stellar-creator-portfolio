/**
 * Tests for listAuditLogs / buildAuditLogWhere (#1915).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    auditLog: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

import { prisma } from '@/lib/prisma';
import { listAuditLogs, buildAuditLogWhere } from '@/server/services/audit';

const row = (i: number) => ({
  id: `log-${i}`,
  userId: 'u1',
  user: { name: 'Ada', email: 'ada@example.com' },
  resource: 'bounty',
  action: 'delete',
  resourceId: `b${i}`,
  errorMessage: null,
  status: 'SUCCESS',
  prevHash: null,
  entryHash: `h${i}`,
  isTampered: false,
  anchoredAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
});

describe('listAuditLogs', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders logs with pagination', async () => {
    vi.mocked(prisma.auditLog.count).mockResolvedValue(60 as never);
    vi.mocked(prisma.auditLog.findMany).mockResolvedValue([row(1), row(2)] as never);

    const result = await listAuditLogs({ page: 2, pageSize: 25 });

    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 25, take: 25 })
    );
    expect(result.total).toBe(60);
    expect(result.totalPages).toBe(3);
    expect(result.page).toBe(2);
    expect(result.items[0]).toMatchObject({
      id: 'log-1',
      action: 'bounty.delete',
      adminName: 'Ada',
      targetId: 'b1',
      entryHash: 'h1',
      timestamp: '2026-01-01T00:00:00.000Z',
    });
  });

  it('clamps page size', async () => {
    vi.mocked(prisma.auditLog.count).mockResolvedValue(0 as never);
    vi.mocked(prisma.auditLog.findMany).mockResolvedValue([] as never);
    const result = await listAuditLogs({ page: 0, pageSize: 10_000 });
    expect(result.pageSize).toBe(100);
    expect(result.page).toBe(1);
    expect(result.totalPages).toBe(1);
  });
});

describe('buildAuditLogWhere', () => {
  it('returns an empty filter when no criteria are given', () => {
    expect(buildAuditLogWhere({})).toEqual({});
  });

  it('splits resource.action and applies a date range', () => {
    const from = new Date('2026-01-01');
    const to = new Date('2026-02-01');
    const where = buildAuditLogWhere({ action: 'user.suspend', from, to });
    expect(where.AND).toEqual([
      { resource: 'user', action: 'suspend' },
      { createdAt: { gte: from, lte: to } },
    ]);
  });

  it('matches actor by id, name or email', () => {
    const where = buildAuditLogWhere({ actor: 'ada' });
    const or = (where.AND as Array<{ OR: unknown[] }>)[0].OR;
    expect(or).toHaveLength(3);
  });
});

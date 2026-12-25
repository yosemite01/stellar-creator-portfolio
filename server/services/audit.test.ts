/**
 * Audit service tests - hash chain verification.
 *
 * Hashes are recomputed in SQL by compute_audit_hash(); these tests feed
 * verifyAuditChain the rows that query would return.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ prisma: { $queryRaw: queryRaw } }));

import { verifyAuditChain } from './audit';

const row = (over: Partial<Record<string, unknown>>) => ({
  id: 'a1',
  prevHash: null,
  entryHash: 'hash-a1',
  recomputedHash: 'hash-a1',
  isTampered: false,
  redactable: false,
  ...over,
});

describe('verifyAuditChain', () => {
  beforeEach(() => {
    queryRaw.mockReset();
  });

  it('is valid for an empty chain', async () => {
    queryRaw.mockResolvedValue([]);
    await expect(verifyAuditChain()).resolves.toEqual({
      isValid: true,
      tamperedEntries: [],
      message: 'No audit entries to verify',
    });
  });

  it('recomputes hashes with the database function', async () => {
    queryRaw.mockResolvedValue([]);
    await verifyAuditChain();
    const sql = (queryRaw.mock.calls[0][0] as TemplateStringsArray).join('?');
    expect(sql).toContain('compute_audit_hash(');
    expect(sql).toContain('ORDER BY "createdAt" ASC, id ASC');
  });

  it('is valid for an intact chain', async () => {
    queryRaw.mockResolvedValue([
      row({}),
      row({ id: 'a2', prevHash: 'hash-a1', entryHash: 'hash-a2', recomputedHash: 'hash-a2' }),
    ]);
    const result = await verifyAuditChain();
    expect(result.isValid).toBe(true);
    expect(result.tamperedEntries).toEqual([]);
  });

  it('flags a broken prevHash link', async () => {
    queryRaw.mockResolvedValue([
      row({}),
      row({ id: 'a2', prevHash: 'wrong-hash', entryHash: 'hash-a2', recomputedHash: 'hash-a2' }),
      row({ id: 'a3', prevHash: 'hash-a2', entryHash: 'hash-a3', recomputedHash: 'hash-a3' }),
    ]);
    const result = await verifyAuditChain();
    expect(result.isValid).toBe(false);
    expect(result.tamperedEntries).toEqual(['a2']);
  });

  it('flags an entry whose content no longer matches its hash', async () => {
    queryRaw.mockResolvedValue([row({ recomputedHash: 'different' })]);
    const result = await verifyAuditChain();
    expect(result.tamperedEntries).toEqual(['a1']);
  });

  it('accepts a hash mismatch only for entries whose user was erased', async () => {
    queryRaw.mockResolvedValue([row({ recomputedHash: 'different', redactable: true })]);
    const result = await verifyAuditChain();
    expect(result.isValid).toBe(true);
  });

  it('flags entries marked isTampered', async () => {
    queryRaw.mockResolvedValue([row({ isTampered: true })]);
    const result = await verifyAuditChain();
    expect(result.isValid).toBe(false);
    expect(result.tamperedEntries).toEqual(['a1']);
  });
});

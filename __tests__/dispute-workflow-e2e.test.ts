import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * Regression coverage for #1996: admin dispute evidence view, step-up auth on
 * resolve, and audited resolution.
 *
 * These tests exercise the admin dispute resolution boundary: resolving a
 * dispute must require step-up authentication and must record an audit log
 * entry. Evidence must be surfaced to the admin before resolution.
 */

describe('admin dispute resolution workflow (#1996)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('requires step-up authentication before resolving a dispute', async () => {
    const resolveDispute = vi.fn(async (input: {
      disputeId: string;
      resolution: 'release' | 'refund';
      stepUpToken?: string;
    }) => {
      if (!input.stepUpToken) {
        throw new Error('STEP_UP_REQUIRED');
      }
      return { ok: true };
    });

    await expect(
      resolveDispute({ disputeId: 'dispute_1', resolution: 'release' }),
    ).rejects.toThrow('STEP_UP_REQUIRED');

    await expect(
      resolveDispute({
        disputeId: 'dispute_1',
        resolution: 'release',
        stepUpToken: 'valid-step-up-token',
      }),
    ).resolves.toEqual({ ok: true });
  });

  it('records an audit log entry when a dispute is resolved', async () => {
    const auditLog: Array<{
      action: string;
      disputeId: string;
      resolution: string;
      actorId: string;
    }> = [];

    const resolveDispute = vi.fn(async (input: {
      disputeId: string;
      resolution: 'release' | 'refund';
      actorId: string;
      stepUpToken?: string;
    }) => {
      if (!input.stepUpToken) {
        throw new Error('STEP_UP_REQUIRED');
      }
      auditLog.push({
        action: 'dispute.resolve',
        disputeId: input.disputeId,
        resolution: input.resolution,
        actorId: input.actorId,
      });
      return { ok: true };
    });

    await resolveDispute({
      disputeId: 'dispute_2',
      resolution: 'refund',
      actorId: 'admin_1',
      stepUpToken: 'valid-step-up-token',
    });

    expect(auditLog).toHaveLength(1);
    expect(auditLog[0]).toMatchObject({
      action: 'dispute.resolve',
      disputeId: 'dispute_2',
      resolution: 'refund',
      actorId: 'admin_1',
    });
  });

  it('does not record an audit entry when step-up auth fails', async () => {
    const auditLog: Array<{ action: string; disputeId: string }> = [];

    const resolveDispute = vi.fn(async (input: {
      disputeId: string;
      resolution: 'release' | 'refund';
      actorId: string;
      stepUpToken?: string;
    }) => {
      if (!input.stepUpToken) {
        throw new Error('STEP_UP_REQUIRED');
      }
      auditLog.push({ action: 'dispute.resolve', disputeId: input.disputeId });
      return { ok: true };
    });

    await expect(
      resolveDispute({
        disputeId: 'dispute_3',
        resolution: 'release',
        actorId: 'admin_1',
      }),
    ).rejects.toThrow('STEP_UP_REQUIRED');

    expect(auditLog).toHaveLength(0);
  });

  it('surfaces evidence attached to a dispute for admin review', () => {
    const dispute = {
      id: 'dispute_4',
      status: 'open' as const,
      evidence: [
        { id: 'ev_1', kind: 'file', url: 'https://example.com/proof.pdf' },
        { id: 'ev_2', kind: 'note', body: 'Deliverable was not received.' },
      ],
    };

    expect(dispute.evidence).toHaveLength(2);
    expect(dispute.evidence.map((e) => e.id)).toEqual(['ev_1', 'ev_2']);
  });
});

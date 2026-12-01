import { describe, expect, it, vi } from 'vitest';
import {
  canPlan,
  checkPlan,
  splitEvenly,
  allowedActions,
  createEscrowClient,
  EscrowApiError,
  fromSeedStatus,
  summarizeMilestones,
  validateDisputeReason,
  type EscrowMilestone,
} from './milestones-client';

function m(over: Partial<EscrowMilestone> & { id: string }): EscrowMilestone {
  return {
    position: 0,
    title: over.id,
    description: null,
    amount: 100,
    status: 'pending',
    submissionNote: null,
    submittedAt: null,
    releasedAt: null,
    releasedAmount: null,
    refundedAmount: null,
    ...over,
  };
}

function jsonResponse(status: number, body: unknown) {
  return new Response(body === undefined ? 'not json' : JSON.stringify(body), { status });
}

describe('createEscrowClient', () => {
  it('builds encoded URLs, sends JSON bodies and same-origin credentials', async () => {
    const f = vi.fn().mockResolvedValue(jsonResponse(200, { escrow: {}, milestones: [] }));
    const c = createEscrowClient(f);
    await c.submit('es/1', 'm 1', '  done  ');
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/escrows/es%2F1/milestones/m%201/submit');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(init.body)).toEqual({ note: 'done' });
    expect(init.headers['Content-Type']).toBe('application/json');
  });

  it('omits an empty note and sends no body on release', async () => {
    const f = vi.fn().mockResolvedValue(jsonResponse(200, {}));
    const c = createEscrowClient(f);
    await c.submit('e', 'm', '   ');
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({});
    await c.release('e', 'm');
    expect(f.mock.calls[1][1].body).toBeUndefined();
  });

  it('clamps the list limit', async () => {
    const f = vi.fn().mockResolvedValue(jsonResponse(200, { escrows: [] }));
    await createEscrowClient(f).list(5000);
    expect(f.mock.calls[0][0]).toBe('/api/escrows?limit=100');
  });

  it('surfaces the API error message and status', async () => {
    const f = vi.fn().mockResolvedValue(jsonResponse(409, { error: 'Milestone is released' }));
    await expect(createEscrowClient(f).release('e', 'm')).rejects.toMatchObject({
      name: 'EscrowApiError',
      status: 409,
      message: 'Milestone is released',
    });
  });

  it('falls back to a friendly message for non-JSON errors', async () => {
    const f = vi.fn().mockResolvedValue(jsonResponse(404, undefined));
    await expect(createEscrowClient(f).get('e')).rejects.toMatchObject({ status: 404, message: 'Escrow not found.' });
  });

  it('maps network failures to status 0', async () => {
    const f = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const err = await createEscrowClient(f).list().catch((e) => e);
    expect(err).toBeInstanceOf(EscrowApiError);
    expect(err.status).toBe(0);
  });
});

describe('validateDisputeReason', () => {
  it('enforces the API length limits on trimmed text', () => {
    expect(validateDisputeReason('   too short ')).toMatch(/at least 10/);
    expect(validateDisputeReason('a'.repeat(2001))).toMatch(/under 2000/);
    expect(validateDisputeReason('The delivered files are missing the source.')).toBeNull();
  });
});

describe('summarizeMilestones', () => {
  it('totals each bucket and finds the next open milestone in order', () => {
    const t = summarizeMilestones(
      [
        m({ id: 'c', position: 2, status: 'pending', amount: 300 }),
        m({ id: 'a', position: 0, status: 'released', amount: 200 }),
        m({ id: 'b', position: 1, status: 'submitted', amount: 250 }),
        m({ id: 'd', position: 3, status: 'disputed', amount: 150 }),
        m({ id: 'e', position: 4, status: 'split', amount: 100, releasedAmount: 60, refundedAmount: 40 }),
      ],
      1000,
    );
    expect(t).toMatchObject({
      total: 1000,
      released: 260,
      refunded: 40,
      inReview: 250,
      disputed: 150,
      pending: 300,
      percentReleased: 26,
      settledCount: 2,
    });
    expect(t.nextMilestone?.id).toBe('b');
  });

  it('handles an empty plan', () => {
    expect(summarizeMilestones([])).toMatchObject({ total: 0, percentReleased: 0, nextMilestone: null });
  });
});

describe('allowedActions', () => {
  it('mirrors the server rules for each role', () => {
    expect(allowedActions(m({ id: 'x', status: 'pending' }), 'creator')).toEqual(['submit', 'dispute']);
    expect(allowedActions(m({ id: 'x', status: 'submitted' }), 'creator')).toEqual(['dispute']);
    expect(allowedActions(m({ id: 'x', status: 'pending' }), 'client')).toEqual(['release', 'dispute']);
    expect(allowedActions(m({ id: 'x', status: 'submitted' }), 'client')).toEqual(['release', 'dispute']);
  });

  it('offers nothing on settled or disputed milestones, or inactive escrows', () => {
    for (const status of ['released', 'refunded', 'split', 'disputed'] as const) {
      expect(allowedActions(m({ id: 'x', status }), 'client')).toEqual([]);
    }
    expect(allowedActions(m({ id: 'x' }), 'client', 'released')).toEqual([]);
  });
});

describe('fromSeedStatus', () => {
  it('maps seed statuses onto API statuses', () => {
    expect(fromSeedStatus('in-review')).toBe('submitted');
    expect(fromSeedStatus('accepted')).toBe('released');
    expect(fromSeedStatus('rejected')).toBe('pending');
  });
});

describe('plan helpers', () => {
  it('sends a trimmed plan with PUT', async () => {
    const f = vi.fn().mockResolvedValue(jsonResponse(200, { escrow: {}, milestones: [] }));
    await createEscrowClient(f).plan('e1', [{ title: ' Draft ', description: '  ', amount: 400 }, { title: 'Final', amount: 600 }]);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/escrows/e1/milestones');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ milestones: [{ title: 'Draft', amount: 400 }, { title: 'Final', amount: 600 }] });
  });

  it('checks totals, row fields and count', () => {
    expect(checkPlan([{ title: 'A', amount: 400 }, { title: 'B', amount: 600 }], 1000).valid).toBe(true);
    expect(checkPlan([{ title: 'A', amount: 400 }], 1000)).toMatchObject({ remaining: 600, error: 'Allocate the remaining 600.', valid: false });
    expect(checkPlan([{ title: 'A', amount: 1200 }], 1000).error).toBe('Over-allocated by 200.');
    expect(checkPlan([{ title: ' ', amount: 1000 }], 1000).rowErrors[0]).toMatch(/title/);
    expect(checkPlan([{ title: 'A', amount: 10.5 }, { title: 'B', amount: 989.5 }], 1000).rowErrors[0]).toMatch(/whole number/);
    expect(checkPlan([], 1000).error).toMatch(/at least one/);
    const many = Array.from({ length: 21 }, () => ({ title: 'x', amount: 1 }));
    expect(checkPlan(many, 21).error).toMatch(/at most 20/);
  });

  it('splits evenly with the remainder on the last part', () => {
    expect(splitEvenly(1000, 3)).toEqual([333, 333, 334]);
    expect(splitEvenly(1000, 0)).toEqual([]);
  });

  it('only lets the client plan while everything is pending', () => {
    const data = { escrow: { id: 'e', bountyId: 'b', clientId: 'c', creatorId: 'k', amount: 1, releasedAmount: 0, refundedAmount: 0, heldAmount: 1, status: 'active' }, milestones: [m({ id: 'a' })] };
    expect(canPlan(data, 'client')).toBe(true);
    expect(canPlan(data, 'creator')).toBe(false);
    expect(canPlan({ ...data, milestones: [m({ id: 'a', status: 'submitted' })] }, 'client')).toBe(false);
  });
});

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

jest.mock('@/server/services/escrow-milestones', () => ({
  releaseMilestone: jest.fn(),
  disputeMilestone: jest.fn(),
}));

jest.mock('@/lib/auth', () => ({
  getSession: jest.fn(),
}));

import { releaseMilestone, disputeMilestone } from '@/server/services/escrow-milestones';
import { getSession } from '@/lib/auth';
import { POST as releasePOST } from '@/app/api/escrows/[id]/milestones/[milestoneId]/release/route';
import { POST as disputePOST } from '@/app/api/escrows/[id]/milestones/[milestoneId]/dispute/route';

const mockRelease = releaseMilestone as jest.MockedFunction<typeof releaseMilestone>;
const mockDispute = disputeMilestone as jest.MockedFunction<typeof disputeMilestone>;
const mockGetSession = getSession as jest.MockedFunction<typeof getSession>;

function makeRequest(body: unknown = {}): Request {
  return new Request('http://localhost/api/escrows/escrow-1/milestones/ms-1/release', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const params = { params: { id: 'escrow-1', milestoneId: 'ms-1' } };

describe('escrow milestone release route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetSession.mockResolvedValue(null);
    const res = await releasePOST(makeRequest(), params);
    expect(res.status).toBe(401);
    expect(mockRelease).not.toHaveBeenCalled();
  });

  it('returns 403 when the creator attempts to release', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'creator-1', role: 'creator' } });
    mockRelease.mockRejectedValue(new Error('FORBIDDEN'));
    const res = await releasePOST(makeRequest(), params);
    expect(res.status).toBe(403);
  });

  it('releases when the client is authorized', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'client-1', role: 'client' } });
    mockRelease.mockResolvedValue({ id: 'ms-1', status: 'RELEASED' } as never);
    const res = await releasePOST(makeRequest(), params);
    expect(res.status).toBe(200);
    expect(mockRelease).toHaveBeenCalledWith(
      expect.objectContaining({ escrowId: 'escrow-1', milestoneId: 'ms-1', actorId: 'client-1' }),
    );
  });

  it('maps invalid state transitions to 409', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'client-1', role: 'client' } });
    mockRelease.mockRejectedValue(new Error('INVALID_STATE'));
    const res = await releasePOST(makeRequest(), params);
    expect(res.status).toBe(409);
  });
});

describe('escrow milestone dispute route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetSession.mockResolvedValue(null);
    const res = await disputePOST(makeRequest({ reason: 'not delivered' }), params);
    expect(res.status).toBe(401);
    expect(mockDispute).not.toHaveBeenCalled();
  });

  it('rejects a missing reason with 400', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'client-1', role: 'client' } });
    const res = await disputePOST(makeRequest({}), params);
    expect(res.status).toBe(400);
    expect(mockDispute).not.toHaveBeenCalled();
  });

  it('allows the client to open a dispute', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'client-1', role: 'client' } });
    mockDispute.mockResolvedValue({ id: 'ms-1', status: 'DISPUTED' } as never);
    const res = await disputePOST(makeRequest({ reason: 'not delivered' }), params);
    expect(res.status).toBe(200);
    expect(mockDispute).toHaveBeenCalledWith(
      expect.objectContaining({ escrowId: 'escrow-1', milestoneId: 'ms-1', actorId: 'client-1' }),
    );
  });

  it('allows the creator to open a dispute', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'creator-1', role: 'creator' } });
    mockDispute.mockResolvedValue({ id: 'ms-1', status: 'DISPUTED' } as never);
    const res = await disputePOST(makeRequest({ reason: 'scope changed' }), params);
    expect(res.status).toBe(200);
    expect(mockDispute).toHaveBeenCalledWith(
      expect.objectContaining({ escrowId: 'escrow-1', milestoneId: 'ms-1', actorId: 'creator-1' }),
    );
  });
});

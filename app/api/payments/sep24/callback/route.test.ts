import { createHmac } from 'crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sep24Transaction = vi.hoisted(() => ({ findUnique: vi.fn(), update: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: { sep24Transaction } }))

import { POST } from './route'

const body = JSON.stringify({ transaction: { id: 'anchor-1', status: 'completed' } })
const sign = (raw: string) => createHmac('sha256', 'cb-secret').update(raw).digest('hex')
const req = (headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost/api/payments/sep24/callback', { method: 'POST', body, headers })

describe('POST /api/payments/sep24/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('SEP24_CALLBACK_SECRET', 'cb-secret')
    sep24Transaction.findUnique.mockResolvedValue({ id: 'tx-1' })
    sep24Transaction.update.mockResolvedValue({ id: 'tx-1', status: 'completed' })
  })
  afterEach(() => vi.unstubAllEnvs())

  it('rejects a missing or wrong signature without touching the DB', async () => {
    expect((await POST(req())).status).toBe(401)
    expect((await POST(req({ 'x-anchor-signature': 'deadbeef' }))).status).toBe(401)
    expect(sep24Transaction.update).not.toHaveBeenCalled()
  })

  it('applies a correctly signed callback, including the status column', async () => {
    const res = await POST(req({ 'x-anchor-signature': sign(body) }))
    expect(res.status).toBe(200)
    expect(sep24Transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'completed' }) }),
    )
  })

  it('refuses unsigned callbacks in production when no secret is configured', async () => {
    vi.stubEnv('SEP24_CALLBACK_SECRET', '')
    vi.stubEnv('NODE_ENV', 'production')
    expect((await POST(req())).status).toBe(503)
  })
})

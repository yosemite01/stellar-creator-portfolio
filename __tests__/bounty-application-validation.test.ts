import { describe, expect, it, vi } from 'vitest'
import { bountyApplicationSchema } from '@/lib/validations/bounty-application'
import { applyOptimistically } from '@/lib/bounties/optimistic-apply'

describe('bountyApplicationSchema', () => {
  it('accepts valid proposal', () => {
    const r = bountyApplicationSchema.safeParse({
      bounty_id: 'bounty-1',
      proposed_budget: 2500,
      timeline: 14,
      proposal: 'a'.repeat(100),
    })
    expect(r.success).toBe(true)
  })

  it('rejects short proposal (under 100 chars)', () => {
    const r = bountyApplicationSchema.safeParse({
      bounty_id: 'bounty-1',
      proposed_budget: 100,
      timeline: 7,
      proposal: 'a'.repeat(99),
    })
    expect(r.success).toBe(false)
  })

  it('rejects negative budget', () => {
    const r = bountyApplicationSchema.safeParse({
      bounty_id: 'bounty-1',
      proposed_budget: -1,
      timeline: 7,
      proposal: 'a'.repeat(100),
    })
    expect(r.success).toBe(false)
  })

  it('rejects budget exceeding 1,000,000', () => {
    const r = bountyApplicationSchema.safeParse({
      bounty_id: 'bounty-1',
      proposed_budget: 1_000_001,
      timeline: 14,
      proposal: 'a'.repeat(100),
    })
    expect(r.success).toBe(false)
  })

  it('rejects timeline exceeding 365 days', () => {
    const r = bountyApplicationSchema.safeParse({
      bounty_id: 'bounty-1',
      proposed_budget: 500,
      timeline: 366,
      proposal: 'a'.repeat(100),
    })
    expect(r.success).toBe(false)
  })

  it('accepts boundary values', () => {
    const r = bountyApplicationSchema.safeParse({
      bounty_id: 'bounty-1',
      proposed_budget: 1_000_000,
      timeline: 365,
      proposal: 'a'.repeat(100),
    })
    expect(r.success).toBe(true)
  })
})

describe('applyOptimistically', () => {
  it('marks applied before request resolves and keeps it on success', async () => {
    const setApplied = vi.fn()
    const onError = vi.fn()
    let resolveRequest: () => void = () => {}
    const request = new Promise<void>((resolve) => {
      resolveRequest = resolve
    })

    const pending = applyOptimistically({
      setApplied,
      onError,
      request: () => request,
    })

    expect(setApplied).toHaveBeenCalledWith(true)
    resolveRequest()
    await pending
    expect(setApplied).toHaveBeenLastCalledWith(true)
    expect(onError).not.toHaveBeenCalled()
  })

  it('rolls back and reports error when request fails', async () => {
    const setApplied = vi.fn()
    const onError = vi.fn()
    const error = new Error('network down')

    await applyOptimistically({
      setApplied,
      onError,
      request: () => Promise.reject(error),
    })

    expect(setApplied).toHaveBeenNthCalledWith(1, true)
    expect(setApplied).toHaveBeenNthCalledWith(2, false)
    expect(onError).toHaveBeenCalledWith(error)
  })
})

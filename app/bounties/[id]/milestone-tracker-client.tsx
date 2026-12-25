'use client'

import { useCallback, useState } from 'react'
import { MilestoneTracker } from '@/components/bounties/milestone-tracker'
import type { Milestone, MilestoneStatus } from '@/lib/services/creators-data'

interface Props {
  bountyId: string
  initialMilestones: Milestone[]
  /** 'freelancer' | 'client' | undefined for demo; wire to session role in production */
  role?: 'freelancer' | 'client'
}

function applyMilestoneUpdate(
  milestones: Milestone[],
  milestoneId: string,
  patch: Partial<Milestone>
): Milestone[] {
  return milestones.map((m) => (m.id === milestoneId ? { ...m, ...patch } : m))
}

export function MilestoneTrackerClient({ initialMilestones, role }: Props) {
  const [milestones, setMilestones] = useState<Milestone[]>(initialMilestones)

  const handleSubmit = useCallback((milestoneId: string) => {
    setMilestones((prev) =>
      applyMilestoneUpdate(prev, milestoneId, { status: 'in-review' })
    )
  }, [])

  const handleAccept = useCallback((milestoneId: string) => {
    setMilestones((prev) =>
      applyMilestoneUpdate(prev, milestoneId, { status: 'released' })
    )
  }, [])

  const handleReject = useCallback((milestoneId: string, comment: string) => {
    setMilestones((prev) =>
      prev.map((m) =>
        m.id === milestoneId
          ? {
              ...m,
              status: 'rejected' as MilestoneStatus,
              comments: [
                ...m.comments,
                {
                  id: crypto.randomUUID(),
                  author: 'client' as const,
                  text: comment,
                  createdAt: new Date().toISOString(),
                },
              ],
            }
          : m
      )
    )
  }, [])

  const handleComment = useCallback((milestoneId: string, text: string) => {
    setMilestones((prev) =>
      prev.map((m) =>
        m.id === milestoneId
          ? {
              ...m,
              comments: [
                ...m.comments,
                {
                  id: crypto.randomUUID(),
                  author: (role ?? 'freelancer') as 'client' | 'freelancer',
                  text,
                  createdAt: new Date().toISOString(),
                },
              ],
            }
          : m
      )
    )
  }, [role])

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Milestones</h2>
      </div>
      <MilestoneTracker
        milestones={milestones}
        role={role}
        onSubmit={handleSubmit}
        onAccept={handleAccept}
        onReject={handleReject}
        onComment={handleComment}
      />
    </div>
  )
}

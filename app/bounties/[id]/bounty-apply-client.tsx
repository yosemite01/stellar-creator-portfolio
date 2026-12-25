'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { BountyApplicationForm } from '@/components/bounties/bounty-application-form'

/** "Apply" call-to-action on the bounty detail page; reveals the application form. */
export function BountyApplyButton({
  bountyId,
  bountyTitle,
  maxBudget,
}: {
  bountyId: string
  bountyTitle: string
  maxBudget: number
}) {
  const [open, setOpen] = useState(false)

  if (!open) {
    return (
      <Button size="lg" onClick={() => setOpen(true)} aria-expanded={false}>
        Apply for this bounty
      </Button>
    )
  }

  return <BountyApplicationForm bountyId={bountyId} bountyTitle={bountyTitle} maxBudget={maxBudget} />
}

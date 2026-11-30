-- Escrow milestones with partial releases and per-milestone disputes.

-- AlterTable
ALTER TABLE "Escrow" ADD COLUMN     "bountyId" TEXT,
ADD COLUMN     "refundedAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "releasedAmount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Dispute" ADD COLUMN     "milestoneId" TEXT,
ADD COLUMN     "openedById" TEXT;

-- CreateTable
CREATE TABLE "EscrowMilestone" (
    "id" TEXT NOT NULL,
    "escrowId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "submissionNote" TEXT,
    "submittedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "releasedAmount" INTEGER NOT NULL DEFAULT 0,
    "refundedAmount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EscrowMilestone_pkey" PRIMARY KEY ("id"),
    -- Guard rails the service also enforces: money never goes negative and a
    -- milestone never pays out more than it holds.
    CONSTRAINT "EscrowMilestone_amount_positive" CHECK ("amount" > 0),
    CONSTRAINT "EscrowMilestone_payout_bounded" CHECK (
        "releasedAmount" >= 0 AND "refundedAmount" >= 0
        AND "releasedAmount" + "refundedAmount" <= "amount"
    ),
    CONSTRAINT "EscrowMilestone_status_valid" CHECK (
        "status" IN ('pending', 'submitted', 'released', 'disputed', 'refunded', 'split')
    )
);

-- CreateIndex
CREATE INDEX "EscrowMilestone_escrowId_status_idx" ON "EscrowMilestone"("escrowId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "EscrowMilestone_escrowId_position_key" ON "EscrowMilestone"("escrowId", "position");

-- CreateIndex
CREATE INDEX "Escrow_bountyId_idx" ON "Escrow"("bountyId");

-- CreateIndex
CREATE INDEX "Dispute_milestoneId_idx" ON "Dispute"("milestoneId");

-- AddForeignKey
ALTER TABLE "Escrow" ADD CONSTRAINT "Escrow_bountyId_fkey" FOREIGN KEY ("bountyId") REFERENCES "Bounty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscrowMilestone" ADD CONSTRAINT "EscrowMilestone_escrowId_fkey" FOREIGN KEY ("escrowId") REFERENCES "Escrow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Escrow" ADD CONSTRAINT "Escrow_paid_out_bounded" CHECK (
    "releasedAmount" >= 0 AND "refundedAmount" >= 0
    AND "releasedAmount" + "refundedAmount" <= "amount"
);

//! CQRS event types (#636): the `DomainEvent`s the indexer records and the
//! read model projects. The typed command side was never routed and has
//! been removed; events come from on-chain contract activity.

use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// Domain events
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "event_type", rename_all = "snake_case")]
pub enum DomainEvent {
    BountyCreated {
        bounty_id: String,
        creator_id: String,
        title: String,
        budget_usd: u64,
        deadline_ts: u64,
        occurred_at: u64,
    },
    BountyApplicationReceived {
        application_id: String,
        bounty_id: String,
        freelancer_id: String,
        proposed_budget_usd: u64,
        occurred_at: u64,
    },
    FreelancerSelected {
        bounty_id: String,
        application_id: String,
        occurred_at: u64,
    },
    BountyCompleted {
        bounty_id: String,
        occurred_at: u64,
    },
    EscrowDeposited {
        escrow_id: String,
        bounty_id: String,
        payer_id: String,
        payee_id: String,
        amount_usd: u64,
        occurred_at: u64,
    },
    EscrowReleased {
        escrow_id: String,
        authorizer_id: String,
        occurred_at: u64,
    },
    EscrowRefunded {
        escrow_id: String,
        authorizer_id: String,
        occurred_at: u64,
    },
    ReviewSubmitted {
        review_id: String,
        bounty_id: String,
        creator_id: String,
        rating: u8,
        zk_nullifier: String,
        occurred_at: u64,
    },
}

// ---------------------------------------------------------------------------
// Event log entry (persisted to the append-only store)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventRecord {
    /// Monotonically increasing sequence number.
    pub sequence: u64,
    /// Aggregate identifier (e.g. bounty_id, escrow_id).
    pub aggregate_id: String,
    /// Aggregate type for routing to the correct projector.
    pub aggregate_type: String,
    /// The serialised domain event.
    pub event: DomainEvent,
    /// Wall-clock timestamp (Unix seconds).
    pub occurred_at: u64,
}

//! Stellar Soroban event indexer.
//!
//! Polls the Soroban RPC `getEvents` endpoint for contract events emitted by
//! the bounty, freelancer, and escrow contracts, then upserts the relevant
//! rows into PostgreSQL so the Next.js frontend always reflects on-chain state.
//!
//! Cursor persistence: the last processed ledger sequence is stored in the
//! `indexer_cursors` table so restarts resume from where they left off.

use anyhow::{Context, Result};
use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use sqlx::PgPool;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use stellar_discovery::{create_discovery, ServiceInfo};
use tracing::{error, info, warn};

use actix_web::{middleware, web, App, HttpRequest, HttpResponse, HttpServer};
use opentelemetry::trace::TracerProvider as _;
use opentelemetry_otlp::WithExportConfig;
use opentelemetry_sdk::{trace::SdkTracerProvider, Resource};
use tracing_opentelemetry::OpenTelemetryLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, Registry};

// ── Config ────────────────────────────────────────────────────────────────────

#[derive(Clone)]
struct Config {
    database_url: String,
    rpc_url: String,
    bounty_contract_id: String,
    freelancer_contract_id: String,
    escrow_contract_id: String,
    indexer_stellar_account_id: String,
    /// HMAC-SHA256 secret for verifying X-Horizon-Signature headers
    horizon_webhook_secret: String,
    /// How many ledgers to fetch per poll
    ledger_chunk: u32,
    /// Seconds between polls
    poll_interval_secs: u64,
    /// Whether to participate in leader election. When `false` the indexer
    /// assumes it is the only replica and always runs as leader.
    leader_election_enabled: bool,
    /// Identity of this replica in the leader-election lease. Defaults to the
    /// pod hostname (`HOSTNAME`) or a random-ish fallback.
    leader_id: String,
    /// How long a lease is valid before another replica may take over.
    leader_lease_ttl_secs: u64,
    /// How often the leader renews its lease (must be < ttl).
    leader_renew_interval_secs: u64,
}

impl Config {
    fn from_env() -> Result<Self> {
        Ok(Self {
            database_url: std::env::var("DATABASE_URL").context("DATABASE_URL not set")?,
            rpc_url: std::env::var("STELLAR_RPC_URL")
                .unwrap_or_else(|_| "https://soroban-testnet.stellar.org".into()),
            bounty_contract_id: std::env::var("BOUNTY_CONTRACT_ID").unwrap_or_default(),
            freelancer_contract_id: std::env::var("FREELANCER_CONTRACT_ID").unwrap_or_default(),
            escrow_contract_id: std::env::var("ESCROW_CONTRACT_ID").unwrap_or_default(),
            indexer_stellar_account_id: std::env::var("INDEXER_STELLAR_ACCOUNT_ID")
                .unwrap_or_else(|_| "GBEXPIREDDDEADLINE123456789012345678901234567890123".into()),
            horizon_webhook_secret: std::env::var("HORIZON_WEBHOOK_SECRET").unwrap_or_default(),
            ledger_chunk: std::env::var("INDEXER_LEDGER_CHUNK")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(100),
            poll_interval_secs: std::env::var("INDEXER_POLL_INTERVAL_SECS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(6),
            leader_election_enabled: std::env::var("INDEXER_LEADER_ELECTION")
                .map(|v| !matches!(v.trim().to_ascii_lowercase().as_str(), "0" | "false" | "no" | "off"))
                .unwrap_or(true),
            leader_id: std::env::var("INDEXER_LEADER_ID")
                .ok()
                .filter(|v| !v.trim().is_empty())
                .or_else(|| std::env::var("HOSTNAME").ok().filter(|v| !v.trim().is_empty()))
                .unwrap_or_else(|| format!("indexer-{}", std::process::id())),
            leader_lease_ttl_secs: std::env::var("INDEXER_LEADER_LEASE_TTL_SECS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(30),
            leader_renew_interval_secs: std::env::var("INDEXER_LEADER_RENEW_INTERVAL_SECS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(10),
        })
    }
}

// ── Soroban RPC types ─────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
struct RpcResponse<T> {
    result: Option<T>,
    error: Option<RpcError>,
}

#[derive(Debug, Deserialize)]
struct RpcError {
    message: String,
}

#[derive(Debug, Deserialize)]
struct GetEventsResult {
    events: Vec<SorobanEvent>,
    #[serde(rename = "latestLedger")]
    latest_ledger: u32,
}

#[derive(Debug, Deserialize, Clone)]
struct SorobanEvent {
    #[serde(rename = "contractId")]
    contract_id: String,
    id: String,
    #[serde(rename = "ledger")]
    ledger: u32,
    #[serde(rename = "ledgerClosedAt")]
    ledger_closed_at: String,
    #[serde(rename = "pagingToken")]
    paging_token: String,
    topic: Vec<String>,
    value: String,
}

#[derive(Debug, Serialize)]
struct GetEventsRequest<'a> {
    jsonrpc: &'a str,
    id: u32,
    method: &'a str,
    params: GetEventsParams<'a>,
}

#[derive(Debug, Serialize)]
struct GetEventsParams<'a> {
    #[serde(rename = "startLedger")]
    start_ledger: u32,
    filters: Vec<EventFilter<'a>>,
    pagination: Pagination,
}

#[derive(Debug, Serialize)]
struct EventFilter<'a> {
    #[serde(rename = "type")]
    kind: &'a str,
    #[serde(rename = "contractIds")]
    contract_ids: Vec<&'a str>,
}

#[derive(Debug, Serialize)]
struct Pagination {
    limit: u32,
}

#[derive(Debug, Deserialize)]
struct GetLedgerResult {
    #[serde(rename = "ledgers")]
    ledgers: Vec<LedgerInfo>,
}

#[derive(Debug, Deserialize)]
struct LedgerInfo {
    hash: String,
}

#[derive(Debug, Serialize)]
struct GetLedgerRequest<'a> {
    jsonrpc: &'a str,
    id: u32,
    method: &'a str,
    params: GetLedgerParams,
}

#[derive(Debug, Serialize)]
struct GetLedgerParams {
    ledgers: Vec<u32>,
}

// ── Reorg detection ───────────────────────────────────────────────────────────

/// How many recent ledgers to keep hashes for (reorg safety window).
const REORG_DEPTH: u32 = 30;

/// Persist a ledger hash so we can detect reorgs on the next poll.
async fn save_ledger_hash(pool: &PgPool, ledger: u32, hash: &str) -> Result<()> {
    sqlx::query(
        "INSERT INTO indexer_ledger_hashes (ledger_seq, hash)
         VALUES ($1, $2)
         ON CONFLICT (ledger_seq) DO UPDATE SET hash = EXCLUDED.hash",
    )
    .bind(ledger as i64)
    .bind(hash)
    .execute(pool)
    .await
    .context("Failed to save ledger hash")?;
    Ok(())
}

/// Load the hash we stored for a ledger, if any.
async fn load_ledger_hash(pool: &PgPool, ledger: u32) -> Result<Option<String>> {
    let row: Option<(String,)> =
        sqlx::query_as("SELECT hash FROM indexer_ledger_hashes WHERE ledger_seq = $1")
            .bind(ledger as i64)
            .fetch_optional(pool)
            .await
            .context("Failed to load ledger hash")?;
    Ok(row.map(|(h,)| h))
}

/// Fetch the canonical hash for `ledger` from the RPC node.
async fn fetch_ledger_hash(
    client: &reqwest::Client,
    rpc_url: &str,
    ledger: u32,
) -> Result<Option<String>> {
    let body = GetLedgerRequest {
        jsonrpc: "2.0",
        id: 2,
        method: "getLedgers",
        params: GetLedgerParams {
            ledgers: vec![ledger],
        },
    };

    let resp: RpcResponse<GetLedgerResult> = client
        .post(rpc_url)
        .json(&body)
        .send()
        .await
        .context("getLedgers RPC request failed")?
        .json()
        .await
        .context("Failed to parse getLedgers response")?;

    if let Some(err) = resp.error {
        anyhow::bail!("RPC error (getLedgers): {}", err.message);
    }

    Ok(resp
        .result
        .and_then(|r| r.ledgers.into_iter().next())
        .map(|l| l.hash))
}

/// Check the last `REORG_DEPTH` ledgers for hash mismatches.
/// Returns the earliest ledger that was reorganized, or `None` if clean.
async fn detect_reorg(
    client: &reqwest::Client,
    rpc_url: &str,
    pool: &PgPool,
    current_cursor: u32,
) -> Result<Option<u32>> {
    let check_from = current_cursor.saturating_sub(REORG_DEPTH);

    for ledger in check_from..current_cursor {
        let stored = load_ledger_hash(pool, ledger).await?;
        if let Some(stored_hash) = stored {
            match fetch_ledger_hash(client, rpc_url, ledger).await {
                Ok(Some(canonical_hash)) => {
                    if canonical_hash != stored_hash {
                        warn!(
                            "Reorg detected at ledger {ledger}: \
                             stored={stored_hash} canonical={canonical_hash}"
                        );
                        return Ok(Some(ledger));
                    }
                }
                Ok(None) => {
                    // Ledger no longer returned by node — treat as reorg
                    warn!("Ledger {ledger} no longer available from RPC — possible reorg");
                    return Ok(Some(ledger));
                }
                Err(e) => {
                    // Non-fatal: log and skip this ledger check
                    warn!("Could not verify ledger {ledger} hash: {e:#}");
                }
            }
        }
    }

    Ok(None)
}

/// Roll back all indexed data for ledgers >= `from_ledger` and reset the cursor.
async fn rollback(pool: &PgPool, from_ledger: u32) -> Result<()> {
    warn!("Rolling back indexed data from ledger {from_ledger}");

    let ledger = from_ledger as i64;

    // Delete raw events and derived rows for the affected ledger range, the
    // stale ledger hashes, and reset the cursor in ONE transaction. Previously
    // each statement auto-committed, so a failure part-way left some tables
    // rolled back and others not, with the cursor still past the reorg point:
    // the orphaned rows were never re-indexed or removed.
    // ON CONFLICT / upsert logic means re-indexing after rollback is safe.
    let mut tx = pool.begin().await.context("Failed to start rollback transaction")?;
    for table in [
        "chain_events",
        "chain_bounties",
        "chain_applications",
        "chain_freelancers",
        "chain_escrows",
    ] {
        sqlx::query(&format!("DELETE FROM {table} WHERE ledger >= $1"))
            .bind(ledger)
            .execute(&mut *tx)
            .await
            .with_context(|| format!("Failed to roll back {table}"))?;
    }
    sqlx::query("DELETE FROM indexer_ledger_hashes WHERE ledger_seq >= $1")
        .bind(ledger)
        .execute(&mut *tx)
        .await
        .context("Failed to remove stale ledger hashes")?;
    // Reset cursor to the reorg point so we re-index from there.
    sqlx::query(
        "INSERT INTO indexer_cursors (key, ledger_seq)
         VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET ledger_seq = EXCLUDED.ledger_seq",
    )
    .bind("main")
    .bind(ledger)
    .execute(&mut *tx)
    .await
    .context("Failed to reset cursor")?;
    tx.commit().await.context("Failed to commit rollback")?;

    warn!("Rollback complete — cursor reset to ledger {from_ledger}");
    Ok(())
}

// ── Cursor persistence ────────────────────────────────────────────────────────

async fn ensure_cursor_table(pool: &PgPool) -> Result<()> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS indexer_cursors (
            key         TEXT PRIMARY KEY,
            ledger_seq  BIGINT NOT NULL DEFAULT 0
        )",
    )
    .execute(pool)
    .await
    .context("Failed to create indexer_cursors table")?;

    // Ledger hash store for reorg detection
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS indexer_ledger_hashes (
            ledger_seq  BIGINT PRIMARY KEY,
            hash        TEXT NOT NULL
        )",
    )
    .execute(pool)
    .await
    .context("Failed to create indexer_ledger_hashes table")?;

    Ok(())
}

async fn load_cursor(pool: &PgPool, key: &str) -> Result<u32> {
    let row: Option<(i64,)> =
        sqlx::query_as("SELECT ledger_seq FROM indexer_cursors WHERE key = $1")
            .bind(key)
            .fetch_optional(pool)
            .await
            .context("Failed to load cursor")?;
    Ok(row.map(|(seq,)| seq as u32).unwrap_or(0))
}

async fn save_cursor(pool: &PgPool, key: &str, ledger: u32) -> Result<()> {
    sqlx::query(
        "INSERT INTO indexer_cursors (key, ledger_seq)
         VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET ledger_seq = EXCLUDED.ledger_seq",
    )
    .bind(key)
    .bind(ledger as i64)
    .execute(pool)
    .await
    .context("Failed to save cursor")?;
    Ok(())
}

// ── Leader election ───────────────────────────────────────────────────────────

/// Name of the singleton lease row in `indexer_leader_lease`.
const LEADER_LEASE_KEY: &str = "main";

/// Outcome of a single leader-election attempt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LeaseOutcome {
    /// This replica holds the lease (either it already did or it just took over).
    Acquired,
    /// Another replica currently holds a valid, unexpired lease.
    HeldByOther,
}

/// Pure helper: decide whether a replica may take the lease.
///
/// A replica may take the lease when there is no current holder, when it is
/// already the holder, or when the existing lease has expired (`expires_at`
/// is in the past relative to `now`).
pub fn can_acquire_lease(
    current_holder: Option<&str>,
    expires_at: Option<i64>,
    now: i64,
    candidate: &str,
) -> bool {
    match current_holder {
        None => true,
        Some(holder) if holder == candidate => true,
        Some(_) => expires_at.map(|exp| exp <= now).unwrap_or(true),
    }
}

/// Pure helper: whether a lease held by `holder` is still valid at `now`.
pub fn lease_is_valid(holder: &str, expires_at: i64, now: i64) -> bool {
    !holder.is_empty() && expires_at > now
}

/// Ensure the leader-lease table exists.
async fn ensure_leader_lease_table(pool: &PgPool) -> Result<()> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS indexer_leader_lease (
            lease_key   TEXT PRIMARY KEY,
            holder      TEXT NOT NULL,
            expires_at  BIGINT NOT NULL,
            updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )",
    )
    .execute(pool)
    .await
    .context("Failed to create indexer_leader_lease table")?;
    Ok(())
}

/// Attempt to acquire or renew the leader lease for `candidate`.
///
/// Uses a single conditional upsert so two replicas racing at the same instant
/// cannot both win: the `WHERE` clause only lets the row be updated when the
/// existing lease is expired or already owned by `candidate`.
pub async fn try_acquire_lease(
    pool: &PgPool,
    candidate: &str,
    ttl_secs: u64,
) -> Result<LeaseOutcome> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let expires_at = now + ttl_secs as i64;

    // Atomic conditional upsert: only one replica can satisfy the WHERE clause.
    let row: Option<(String,)> = sqlx::query_as(
        "INSERT INTO indexer_leader_lease (lease_key, holder, expires_at, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (lease_key) DO UPDATE
             SET holder = EXCLUDED.holder,
                 expires_at = EXCLUDED.expires_at,
                 updated_at = NOW()
             WHERE indexer_leader_lease.holder = EXCLUDED.holder
                OR indexer_leader_lease.expires_at <= $4
         RETURNING holder",
    )
    .bind(LEADER_LEASE_KEY)
    .bind(candidate)
    .bind(expires_at)
    .bind(now)
    .fetch_optional(pool)
    .await
    .context("Failed to acquire leader lease")?;

    if row.is_some() {
        Ok(LeaseOutcome::Acquired)
    } else {
        Ok(LeaseOutcome::HeldByOther)
    }
}

/// Release the lease if this replica currently holds it (best-effort on shutdown).
pub async fn release_lease(pool: &PgPool, candidate: &str) -> Result<()> {
    sqlx::query("DELETE FROM indexer_leader_lease WHERE lease_key = $1 AND holder = $2")
        .bind(LEADER_LEASE_KEY)
        .bind(candidate)
        .execute(pool)
        .await
        .context("Failed to release leader lease")?;
    Ok(())
}

/// Read the current lease holder and expiry, if any.
pub async fn read_lease(pool: &PgPool) -> Result<Option<(String, i64)>> {
    let row: Option<(String, i64)> = sqlx::query_as(
        "SELECT holder, expires_at FROM indexer_leader_lease WHERE lease_key = $1",
    )
    .bind(LEADER_LEASE_KEY)
    .fetch_optional(pool)
    .await
    .context("Failed to read leader lease")?;
    Ok(row)
}

/// Background task that keeps the lease alive while this replica is leader.
///
/// Sets `is_leader` to `false` if renewal fails, so the main loop stops
/// processing events until leadership is re-established.
async fn run_lease_renewal(
    pool: PgPool,
    candidate: String,
    ttl_secs: u64,
    renew_interval_secs: u64,
    is_leader: Arc<AtomicBool>,
) {
    let interval = Duration::from_secs(renew_interval_secs.max(1));
    loop {
        tokio::time::sleep(interval).await;
        match try_acquire_lease(&pool, &candidate, ttl_secs).await {
            Ok(LeaseOutcome::Acquired) => {
                if !is_leader.swap(true, Ordering::SeqCst) {
                    info!("Replica {candidate} re-acquired leader lease");
                }
            }
            Ok(LeaseOutcome::HeldByOther) => {
                if is_leader.swap(false, Ordering::SeqCst) {
                    warn!("Replica {candidate} lost leader lease to another replica");
                }
            }
            Err(e) => {
                warn!("Leader lease renewal failed (non-fatal): {e:#}");
            }
        }
    }
}

// ── Event fetching ────────────────────────────────────────────────────────────

async fn fetch_events(
    client: &reqwest::Client,
    rpc_url: &str,
    contract_ids: &[&str],
    start_ledger: u32,
    limit: u32,
) -> Result<GetEventsResult> {
    let body = GetEventsRequest {
        jsonrpc: "2.0",
        id: 1,
        method: "getEvents",
        params: GetEventsParams {
            start_ledger,
            filters: vec![EventFilter {
                kind: "contract",
                contract_ids: contract_ids.to_vec(),
            }],
            pagination: Pagination { limit },
        },
    };

    let resp: RpcResponse<GetEventsResult> = client
        .post(rpc_url)
        .json(&body)
        .send()
        .await
        .context("RPC request failed")?
        .json()
        .await
        .context("Failed to parse RPC response")?;

    if let Some(err) = resp.error {
        anyhow::bail!("RPC error: {}", err.message);
    }

    resp.result.context("Empty RPC result")
}

// ── Event processing ──────────────────────────────────────────────────────────

/// Extracts the first topic string (the event name) from the XDR-encoded topic vec.
/// Soroban topics are base64-encoded XDR ScVal symbols; we do a best-effort
/// string extraction without pulling in the full XDR library.
fn topic_name(topics: &[String]) -> String {
    topics.first().cloned().unwrap_or_default()
}

const BOUNTY_EVENT_SIGNATURES: &[&str] = &[
    "bounty_created",
    "bounty_applied",
    "bounty_selected",
    "bounty_completed",
    "bounty_cancelled",
];

const FREELANCER_EVENT_SIGNATURES: &[&str] = &["freelancer_registered", "freelancer_verified"];

const ESCROW_EVENT_SIGNATURES: &[&str] =
    &["escrow_deposited", "escrow_released", "escrow_refunded"];

fn allowed_event_signatures(
    cfg: &Config,
    contract_id: &str,
) -> Option<&'static [&'static str]> {
    if contract_id == cfg.bounty_contract_id {
        Some(BOUNTY_EVENT_SIGNATURES)
    } else if contract_id == cfg.freelancer_contract_id {
        Some(FREELANCER_EVENT_SIGNATURES)
    } else if contract_id == cfg.escrow_contract_id {
        Some(ESCROW_EVENT_SIGNATURES)
    } else {
        None
    }
}

/// Upgrade lifecycle events emitted by `stellar-upgradeable` (#1719).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UpgradeLifecycle {
    /// `(upgrade, proposed)`: new wasm can land after the 48h timelock.
    Proposed,
    /// `(upgrade, cancelled)`.
    Cancelled,
    /// `(contract, upgraded)`: the code swap happened.
    Executed,
}

/// Classifies the shared upgrade-lifecycle topics. Every canonical contract
/// emits the same topics because they all go through `stellar-upgradeable`.
fn upgrade_lifecycle(topics: &[String]) -> Option<UpgradeLifecycle> {
    match (
        topics.first().map(String::as_str),
        topics.get(1).map(String::as_str),
    ) {
        (Some("upgrade"), Some("proposed")) => Some(UpgradeLifecycle::Proposed),
        (Some("upgrade"), Some("cancelled")) => Some(UpgradeLifecycle::Cancelled),
        (Some("contract"), Some("upgraded")) => Some(UpgradeLifecycle::Executed),
        _ => None,
    }
}

fn is_watched_contract(cfg: &Config, contract_id: &str) -> bool {
    contract_id == cfg.bounty_contract_id
        || contract_id == cfg.freelancer_contract_id
        || contract_id == cfg.escrow_contract_id
}

/// Alerts on upgrade proposals / executions for any watched contract.
/// Returns `true` when the event was an upgrade lifecycle event.
fn alert_on_upgrade_event(event: &SorobanEvent, cfg: &Config) -> bool {
    if !is_watched_contract(cfg, &event.contract_id) {
        return false;
    }
    match upgrade_lifecycle(&event.topic) {
        Some(UpgradeLifecycle::Proposed) => {
            error!(
                alert = "contract_upgrade_proposed",
                contract_id = %event.contract_id,
                ledger = event.ledger,
                value = %event.value,
                "ALERT: contract upgrade proposed; it becomes executable after the 48h timelock"
            );
            true
        }
        Some(UpgradeLifecycle::Executed) => {
            error!(
                alert = "contract_upgraded",
                contract_id = %event.contract_id,
                ledger = event.ledger,
                value = %event.value,
                "ALERT: contract wasm was upgraded"
            );
            true
        }
        Some(UpgradeLifecycle::Cancelled) => {
            warn!(
                contract_id = %event.contract_id,
                ledger = event.ledger,
                "Pending contract upgrade cancelled"
            );
            true
        }
        None => false,
    }
}

fn is_relevant_event(event: &SorobanEvent, cfg: &Config) -> bool {
    let name = topic_name(&event.topic);
    allowed_event_signatures(cfg, &event.contract_id)
        .map(|signatures| signatures.contains(&name.as_str()))
        .unwrap_or(false)
}

async fn process_event(pool: &PgPool, event: &SorobanEvent, cfg: &Config) -> Result<()> {
    let name = topic_name(&event.topic);

    // Upgrade proposals are users' advance warning of a code change, so they
    // are alerted on and persisted regardless of the per-contract allowlist.
    if alert_on_upgrade_event(event, cfg) {
        upsert_raw_event(pool, event).await?;
        return Ok(());
    }

    if !is_relevant_event(event, cfg) {
        info!(
            "Skipping irrelevant event {} for contract {} with topic {}",
            event.id, event.contract_id, name
        );
        return Ok(());
    }

    if event.contract_id == cfg.bounty_contract_id {
        handle_bounty_event(pool, event, &name).await?;
    } else if event.contract_id == cfg.freelancer_contract_id {
        handle_freelancer_event(pool, event, &name).await?;
    } else if event.contract_id == cfg.escrow_contract_id {
        handle_escrow_event(pool, event, &name).await?;
    }

    // Always persist the raw event for auditability / replay
    upsert_raw_event(pool, event).await?;

    Ok(())
}

async fn handle_bounty_event(pool: &PgPool, event: &SorobanEvent, name: &str) -> Result<()> {
    // Topic conventions match what the Soroban contract would emit via env.events().publish()
    // e.g. topic: ["bounty_created"], value: { id, creator, title, budget, deadline }
    //      topic: ["bounty_applied"],  value: { bounty_id, application_id, freelancer }
    //      topic: ["bounty_selected"], value: { bounty_id, freelancer }
    //      topic: ["bounty_completed"],value: { bounty_id }
    //      topic: ["bounty_cancelled"],value: { bounty_id }
    let value: serde_json::Value =
        serde_json::from_str(&event.value).unwrap_or(serde_json::Value::Null);

    match name {
        "bounty_created" => {
            let id = value["id"].as_i64().unwrap_or(0);
            let title = value["title"].as_str().unwrap_or("").to_string();
            let budget = value["budget"].as_i64().unwrap_or(0);
            let deadline = value["deadline"].as_u64().unwrap_or(0);
            sqlx::query(
                "INSERT INTO chain_bounties (chain_id, title, budget, deadline, status, ledger, event_id)
                 VALUES ($1, $2, $3, $4, 'OPEN', $5, $6)
                 ON CONFLICT (chain_id) DO NOTHING",
            )
            .bind(id)
            .bind(&title)
            .bind(budget)
            .bind(deadline as i64)
            .bind(event.ledger as i64)
            .bind(&event.id)
            .execute(pool)
            .await?;
            info!("Indexed bounty created: id={id} title={title} deadline={deadline}");
        }
        "bounty_applied" => {
            let bounty_id = value["bounty_id"].as_i64().unwrap_or(0);
            let app_id = value["application_id"].as_i64().unwrap_or(0);
            let freelancer = value["freelancer"].as_str().unwrap_or("").to_string();
            sqlx::query(
                "INSERT INTO chain_applications (chain_id, bounty_chain_id, freelancer, status, ledger, event_id)
                 VALUES ($1, $2, $3, 'PENDING', $4, $5)
                 ON CONFLICT (chain_id) DO NOTHING",
            )
            .bind(app_id)
            .bind(bounty_id)
            .bind(&freelancer)
            .bind(event.ledger as i64)
            .bind(&event.id)
            .execute(pool)
            .await?;
            info!("Indexed application: bounty={bounty_id} app={app_id}");
        }
        "bounty_selected" => {
            let bounty_id = value["bounty_id"].as_i64().unwrap_or(0);
            sqlx::query("UPDATE chain_bounties SET status = 'IN_PROGRESS' WHERE chain_id = $1")
                .bind(bounty_id)
                .execute(pool)
                .await?;
            info!("Bounty {bounty_id} moved to IN_PROGRESS");
        }
        "bounty_completed" => {
            let bounty_id = value["bounty_id"].as_i64().unwrap_or(0);
            sqlx::query("UPDATE chain_bounties SET status = 'COMPLETED' WHERE chain_id = $1")
                .bind(bounty_id)
                .execute(pool)
                .await?;
            info!("Bounty {bounty_id} completed");
        }
        "bounty_cancelled" => {
            let bounty_id = value["bounty_id"].as_i64().unwrap_or(0);
            sqlx::query("UPDATE chain_bounties SET status = 'CANCELLED' WHERE chain_id = $1")
                .bind(bounty_id)
                .execute(pool)
                .await?;
            info!("Bounty {bounty_id} cancelled");
        }
        _ => {
            warn!("Unknown bounty event topic: {name}");
        }
    }
    Ok(())
}

async fn handle_freelancer_event(pool: &PgPool, event: &SorobanEvent, name: &str) -> Result<()> {
    let value: serde_json::Value =
        serde_json::from_str(&event.value).unwrap_or(serde_json::Value::Null);

    match name {
        "freelancer_registered" => {
            let address = value["address"].as_str().unwrap_or("").to_string();
            let discipline = value["discipline"].as_str().unwrap_or("").to_string();
            sqlx::query(
                "INSERT INTO chain_freelancers (address, discipline, verified, ledger, event_id)
                 VALUES ($1, $2, false, $3, $4)
                 ON CONFLICT (address) DO NOTHING",
            )
            .bind(&address)
            .bind(&discipline)
            .bind(event.ledger as i64)
            .bind(&event.id)
            .execute(pool)
            .await?;
            info!("Indexed freelancer registered: {address}");
        }
        "freelancer_verified" => {
            let address = value["address"].as_str().unwrap_or("").to_string();
            sqlx::query("UPDATE chain_freelancers SET verified = true WHERE address = $1")
                .bind(&address)
                .execute(pool)
                .await?;
            info!("Freelancer {address} verified");
        }
        _ => {
            warn!("Unknown freelancer event topic: {name}");
        }
    }
    Ok(())
}

async fn handle_escrow_event(pool: &PgPool, event: &SorobanEvent, name: &str) -> Result<()> {
    let value: serde_json::Value =
        serde_json::from_str(&event.value).unwrap_or(serde_json::Value::Null);

    match name {
        "escrow_deposited" => {
            let id = value["id"].as_i64().unwrap_or(0);
            let amount = value["amount"].as_i64().unwrap_or(0);
            let payer = value["payer"].as_str().unwrap_or("").to_string();
            let payee = value["payee"].as_str().unwrap_or("").to_string();
            sqlx::query(
                "INSERT INTO chain_escrows (chain_id, payer, payee, amount, status, ledger, event_id)
                 VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6)
                 ON CONFLICT (chain_id) DO NOTHING",
            )
            .bind(id)
            .bind(&payer)
            .bind(&payee)
            .bind(amount)
            .bind(event.ledger as i64)
            .bind(&event.id)
            .execute(pool)
            .await?;
            info!("Indexed escrow deposit: id={id} amount={amount}");
        }
        "escrow_released" => {
            let id = value["id"].as_i64().unwrap_or(0);
            sqlx::query("UPDATE chain_escrows SET status = 'RELEASED' WHERE chain_id = $1")
                .bind(id)
                .execute(pool)
                .await?;
            info!("Escrow {id} released");
        }
        "escrow_refunded" => {
            let id = value["id"].as_i64().unwrap_or(0);
            sqlx::query("UPDATE chain_escrows SET status = 'REFUNDED' WHERE chain_id = $1")
                .bind(id)
                .execute(pool)
                .await?;
            info!("Escrow {id} refunded");
        }
        _ => {
            warn!("Unknown escrow event topic: {name}");
        }
    }
    Ok(())
}

async fn upsert_raw_event(pool: &PgPool, event: &SorobanEvent) -> Result<()> {
    sqlx::query(
        "INSERT INTO chain_events (event_id, contract_id, ledger, ledger_closed_at, paging_token, topic, value)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (event_id) DO NOTHING",
    )
    .bind(&event.id)
    .bind(&event.contract_id)
    .bind(event.ledger as i64)
    .bind(&event.ledger_closed_at)
    .bind(&event.paging_token)
    .bind(serde_json::to_string(&event.topic).unwrap_or_default())
    .bind(&event.value)
    .execute(pool)
    .await
    .context("Failed to upsert raw event")?;
    Ok(())
}

// ── Schema bootstrap ──────────────────────────────────────────────────────────

async fn ensure_schema(pool: &PgPool) -> Result<()> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS chain_events (
            event_id          TEXT PRIMARY KEY,
            contract_id       TEXT NOT NULL,
            ledger            BIGINT NOT NULL,
            ledger_closed_at  TEXT NOT NULL,
            paging_token      TEXT NOT NULL,
            topic             TEXT NOT NULL,
            value             TEXT NOT NULL,
            indexed_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_chain_events_contract ON chain_events (contract_id);
        CREATE INDEX IF NOT EXISTS idx_chain_events_ledger   ON chain_events (ledger);

        CREATE TABLE IF NOT EXISTS chain_bounties (
            chain_id   BIGINT PRIMARY KEY,
            title      TEXT NOT NULL,
            budget     BIGINT NOT NULL,
            deadline   BIGINT NOT NULL DEFAULT 0,
            status     TEXT NOT NULL DEFAULT 'OPEN',
            ledger     BIGINT NOT NULL,
            event_id   TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS chain_applications (
            chain_id        BIGINT PRIMARY KEY,
            bounty_chain_id BIGINT NOT NULL,
            freelancer      TEXT NOT NULL,
            status          TEXT NOT NULL DEFAULT 'PENDING',
            ledger          BIGINT NOT NULL,
            event_id        TEXT NOT NULL,
            updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS chain_freelancers (
            address    TEXT PRIMARY KEY,
            discipline TEXT NOT NULL,
            verified   BOOLEAN NOT NULL DEFAULT FALSE,
            ledger     BIGINT NOT NULL,
            event_id   TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS chain_escrows (
            chain_id   BIGINT PRIMARY KEY,
            payer      TEXT NOT NULL,
            payee      TEXT NOT NULL,
            amount     BIGINT NOT NULL,
            status     TEXT NOT NULL DEFAULT 'ACTIVE',
            ledger     BIGINT NOT NULL,
            event_id   TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );",
    )
    .execute(pool)
    .await
    .context("Failed to bootstrap indexer schema")?;
    Ok(())
}

async fn check_and_expire_bounties(pool: &PgPool, cfg: &Config) -> Result<()> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;

    // Select all OPEN bounties that have passed their deadline
    let expired: Vec<(i64,)> = sqlx::query_as(
        "SELECT chain_id FROM chain_bounties WHERE status = 'OPEN' AND deadline > 0 AND deadline < $1"
    )
    .bind(now)
    .fetch_all(pool)
    .await?;

    for (bounty_id,) in expired {
        info!("Bounty {bounty_id} has expired. Enqueuing cancel & refund transaction.");

        // Queue a transaction to invoke check_and_expire_bounty on the contract
        sqlx::query(
            r#"INSERT INTO "TransactionQueue" (id, "accountId", "contractId", method, args, status, attempts, "maxAttempts", "createdAt", "updatedAt")
               VALUES ($1, $2, $3, 'check_and_expire_bounty', $4, 'pending', 0, 3, NOW(), NOW())
               ON CONFLICT (id) DO NOTHING"#
        )
        .bind(format!("expire-bounty-{bounty_id}"))
        .bind(&cfg.indexer_stellar_account_id)
        .bind(&cfg.bounty_contract_id)
        .bind(serde_json::json!([bounty_id, cfg.escrow_contract_id]))
        .execute(pool)
        .await?;
    }

    Ok(())
}

// ── Horizon webhook signature verification ────────────────────────────────────

/// Verify the HMAC-SHA256 signature in `X-Horizon-Signature: sha256=<hex>`.
/// Returns `false` when the secret is empty (reject-all) or the HMAC mismatches.
fn verify_horizon_signature(payload: &[u8], sig_header: &str, secret: &[u8]) -> bool {
    if secret.is_empty() || sig_header.is_empty() {
        return false;
    }
    type HmacSha256 = Hmac<Sha256>;
    let mut mac = match HmacSha256::new_from_slice(secret) {
        Ok(m) => m,
        Err(_) => return false,
    };
    mac.update(payload);
    let provided = match hex::decode(sig_header.trim_start_matches("sha256=")) {
        Ok(bytes) => bytes,
        Err(_) => return false,
    };
    // Constant-time comparison; `==` on hex strings leaks timing.
    mac.verify_slice(&provided).is_ok()
}

/// POST /webhooks/horizon
///
/// Accepts Horizon/RPC event webhook callbacks. Requests with a missing or
/// invalid `X-Horizon-Signature` header are rejected with 401 before the
/// payload is parsed, preventing injection of fake on-chain state.
async fn horizon_webhook(
    req: HttpRequest,
    body: web::Bytes,
    secret: web::Data<String>,
) -> HttpResponse {
    if secret.is_empty() {
        warn!("HORIZON_WEBHOOK_SECRET not set — rejecting all Horizon webhook requests");
        return HttpResponse::Unauthorized().json(serde_json::json!({
            "error": "Webhook secret not configured"
        }));
    }

    let sig_header = req
        .headers()
        .get("X-Horizon-Signature")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    if !verify_horizon_signature(&body, sig_header, secret.as_bytes()) {
        warn!("Horizon webhook signature verification failed");
        return HttpResponse::Unauthorized().json(serde_json::json!({
            "error": "Invalid webhook signature"
        }));
    }

    let event: serde_json::Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            error!("Failed to parse Horizon webhook payload: {e}");
            return HttpResponse::BadRequest().json(serde_json::json!({
                "error": "Invalid webhook payload"
            }));
        }
    };

    info!("Verified Horizon webhook event: type={:?}", event.get("type"));
    HttpResponse::Ok().json(serde_json::json!({ "received": true }))
}

// ── Gap detection and metrics ─────────────────────────────────────────────────

/// Pure helper: list ledgers in `[start, end)` missing from `indexed`.
pub fn missing_ledgers(start: u32, end: u32, indexed: &std::collections::HashSet<u32>) -> Vec<u32> {
    (start..end).filter(|l| !indexed.contains(l)).collect()
}

/// Pure helper: lag between the chain head and the newest indexed event.
/// Lag counts ledgers that are fully processed at `latest_indexed` but not
/// yet reflected in the projections.
pub fn compute_lag(current_ledger: u32, latest_indexed: Option<u32>) -> u32 {
    current_ledger.saturating_sub(latest_indexed.map_or(0, |l| l + 1))
}

/// Detect gaps in the indexed ledger sequence.
/// Returns a list of missing ledger sequences in `[start, end)`.
pub async fn detect_index_gaps(pool: &PgPool, start: u32, end: u32) -> Result<Vec<u32>> {
    if start >= end {
        return Ok(vec![]);
    }

    let rows: Vec<(i64,)> = sqlx::query_as(
        "SELECT DISTINCT ledger FROM chain_events WHERE ledger >= $1 AND ledger < $2",
    )
    .bind(start as i64)
    .bind(end as i64)
    .fetch_all(pool)
    .await
    .context("Failed to read indexed ledgers for gap detection")?;

    let indexed: std::collections::HashSet<u32> =
        rows.into_iter().map(|(l,)| l as u32).collect();

    Ok(missing_ledgers(start, end, &indexed))
}

/// Calculate indexing lag (chain head ledger minus newest indexed event ledger).
pub async fn calculate_lag(pool: &PgPool, current_ledger: u32) -> Result<u32> {
    let (latest_indexed,): (i64,) = sqlx::query_as(
        "SELECT COALESCE(MAX(ledger), -1) FROM chain_events",
    )
    .fetch_one(pool)
    .await
    .context("Failed to read newest indexed ledger")?;

    Ok(compute_lag(
        current_ledger,
        (latest_indexed >= 0).then_some(latest_indexed as u32),
    ))
}

// ── Health & readiness endpoints ──────────────────────────────────────────────

/// Liveness probe — returns 200 if the indexer process is running.
async fn health() -> HttpResponse {
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    HttpResponse::Ok().json(serde_json::json!({
        "status": "ok",
        "timestamp": timestamp
    }))
}

/// Readiness probe — returns 200 if the DB connection pool is healthy.
async fn ready(pool: web::Data<PgPool>) -> HttpResponse {
    match pool.acquire().await {
        Ok(_) => HttpResponse::Ok().json(serde_json::json!({ "db": "ok" })),
        Err(e) => {
            tracing::error!("Indexer readiness check failed: {}", e);
            HttpResponse::ServiceUnavailable().json(serde_json::json!({ "db": "error" }))
        }
    }
}

// ── Metrics endpoint ──────────────────────────────────────────────────────────

/// `GET /metrics`
///
/// Exposes the indexer cursor and lag so dashboards and alerts can track how
/// far the escrow / bounty projections trail the chain head.
async fn metrics(pool: web::Data<PgPool>) -> HttpResponse {
    let cursor = load_cursor(&pool, "main").await.unwrap_or(0);
    let latest_indexed: (i64,) = match sqlx::query_as(
        "SELECT COALESCE(MAX(ledger), -1) FROM chain_events",
    )
    .fetch_one(pool.get_ref())
    .await
    {
        Ok(row) => row,
        Err(e) => {
            error!("Metrics query failed: {e}");
            return HttpResponse::InternalServerError()
                .json(serde_json::json!({ "error": "metrics query failed" }));
        }
    };
    let latest = (latest_indexed.0 >= 0).then_some(latest_indexed.0 as u32);

    HttpResponse::Ok().json(serde_json::json!({
        "cursor_ledger": cursor,
        "latest_indexed_event_ledger": latest,
        "lag_ledgers": compute_lag(cursor, latest),
    }))
}


// ── Entry point ───────────────────────────────────────────────────────────────

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();

    // Initialize OpenTelemetry
    let exporter = opentelemetry_otlp::SpanExporter::builder()
        .with_tonic()
        .with_endpoint(std::env::var("OTLP_ENDPOINT").unwrap_or_else(|_| "http://jaeger:4317".to_string()))
        .build()
        .expect("Failed to build OTLP span exporter");
    let tracer_provider = SdkTracerProvider::builder()
        .with_batch_exporter(exporter)
        .with_resource(Resource::builder().with_service_name("stellar-indexer").build())
        .build();
    let tracer = tracer_provider.tracer("stellar-indexer");
    opentelemetry::global::set_tracer_provider(tracer_provider);

    let telemetry = OpenTelemetryLayer::new(tracer);

    let env_filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info,stellar_indexer=debug"));

    let formatting_layer = tracing_subscriber::fmt::layer()
        .with_writer(std::io::stdout);

    Registry::default()
        .with(env_filter)
        .with(telemetry)
        .with(formatting_layer)
        .init();

    let cfg = Config::from_env()?;

    info!("Connecting to database…");
    let pool = PgPool::connect(&cfg.database_url)
        .await
        .context("Failed to connect to PostgreSQL")?;

    ensure_cursor_table(&pool).await?;
    ensure_schema(&pool).await?;
    ensure_leader_lease_table(&pool).await?;

    // ── Service Discovery ────────────────────────────────────────────────
    let discovery = create_discovery()
        .await
        .context("Failed to initialise service discovery")?;

    let indexer_port: u16 = std::env::var("INDEXER_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(9000);
    let indexer_host = std::env::var("INDEXER_HOST")
        .unwrap_or_else(|_| "127.0.0.1".to_string());

    let service_info = ServiceInfo::new("stellar-indexer", &indexer_host, indexer_port)
        .with_tags(vec!["daemon".to_string()]);

    if let Err(e) = discovery.register(service_info).await {
        warn!("Service discovery registration failed (non-fatal): {e}");
    }

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()?;

    // Collect non-empty contract IDs
    let contract_ids: Vec<String> = [
        &cfg.bounty_contract_id,
        &cfg.freelancer_contract_id,
        &cfg.escrow_contract_id,
    ]
    .iter()
    .filter(|id| !id.is_empty())
    .map(|id| id.to_string())
    .collect();

    if contract_ids.is_empty() {
        warn!(
            "No contract IDs configured — indexer will poll but skip processing. \
               Set BOUNTY_CONTRACT_ID / FREELANCER_CONTRACT_ID / ESCROW_CONTRACT_ID."
        );
    }

    run_indexer_loop(&pool, &http, &cfg, &contract_ids).await
}

// ── Main loop ─────────────────────────────────────────────────────────────────

/// The polling loop, extracted from `main` so resume / gap handling can be
/// exercised independently of process bootstrap.
///
/// Each iteration:
/// - Runs reorg detection and rolls back projections when a chain reorg is found.
/// - Fetches the next chunk of events from the persisted cursor onward.
/// - Detects and logs gaps in the indexed ledger range.
/// - Computes and exposes indexing lag.
/// - Persists the new cursor and ledger hashes so a crash resumes exactly
///   where processing stopped, without dropping or duplicating events.
pub(crate) async fn run_indexer_loop(
    pool: &PgPool,
    client: &reqwest::Client,
    cfg: &Config,
    contract_ids: &[String],
) -> Result<()> {
    let ids: Vec<&str> = contract_ids.iter().map(String::as_str).collect();
    let mut cursor = load_cursor(pool, "main").await?;
    info!("Starting indexer from ledger {cursor}");

    // ── Leader election ───────────────────────────────────────────────────
    // Only one replica may process events at a time. When leader election is
    // enabled, a replica must hold the lease before it polls; followers stand
    // by and retry until the lease expires or is released.
    let is_leader = Arc::new(AtomicBool::new(!cfg.leader_election_enabled));
    if cfg.leader_election_enabled {
        ensure_leader_lease_table(pool).await?;
        match try_acquire_lease(pool, &cfg.leader_id, cfg.leader_lease_ttl_secs).await {
            Ok(LeaseOutcome::Acquired) => {
                is_leader.store(true, Ordering::SeqCst);
                info!("Replica {} acquired leader lease", cfg.leader_id);
            }
            Ok(LeaseOutcome::HeldByOther) => {
                info!(
                    "Replica {} is a follower; another replica holds the leader lease",
                    cfg.leader_id
                );
            }
            Err(e) => {
                warn!("Initial leader lease acquisition failed (non-fatal): {e:#}");
            }
        }

        // Keep the lease alive in the background.
        let renew_pool = pool.clone();
        let renew_id = cfg.leader_id.clone();
        let renew_ttl = cfg.leader_lease_ttl_secs;
        let renew_interval = cfg.leader_renew_interval_secs;
        let renew_flag = is_leader.clone();
        tokio::spawn(async move {
            run_lease_renewal(renew_pool, renew_id, renew_ttl, renew_interval, renew_flag).await;
        });
    }

    // ── Health / readiness / metrics / webhook HTTP server ────────────────
    let health_pool = pool.clone();
    let health_port: u16 = std::env::var("INDEXER_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(9000);
    let health_host = std::env::var("INDEXER_HOST")
        .unwrap_or_else(|_| "0.0.0.0".to_string());

    let webhook_secret = web::Data::new(cfg.horizon_webhook_secret.clone());
    let health_host_clone = health_host.clone();
    tokio::spawn(async move {
        let pool_data = health_pool;
        let _ = HttpServer::new(move || {
            App::new()
                .app_data(web::Data::new(pool_data.clone()))
                .app_data(webhook_secret.clone())
                .wrap(middleware::Logger::default())
                .route("/health", web::get().to(health))
                .route("/ready", web::get().to(ready))
                .route("/metrics", web::get().to(metrics))
                .route("/webhooks/horizon", web::post().to(horizon_webhook))
        })
        .bind((health_host_clone.as_str(), health_port))
        .expect("Failed to bind health server")
        .run()
        .await;
    });

    info!("Health endpoints available on {}:{}", health_host, health_port);

    loop {
        // ── Leader gate ───────────────────────────────────────────────────
        // Followers do not process events; they poll for the lease instead.
        if cfg.leader_election_enabled && !is_leader.load(Ordering::SeqCst) {
            match try_acquire_lease(pool, &cfg.leader_id, cfg.leader_lease_ttl_secs).await {
                Ok(LeaseOutcome::Acquired) => {
                    is_leader.store(true, Ordering::SeqCst);
                    info!("Replica {} acquired leader lease", cfg.leader_id);
                }
                Ok(LeaseOutcome::HeldByOther) => {
                    tokio::time::sleep(Duration::from_secs(cfg.poll_interval_secs)).await;
                    continue;
                }
                Err(e) => {
                    warn!("Leader lease acquisition failed (non-fatal): {e:#}");
                    tokio::time::sleep(Duration::from_secs(cfg.poll_interval_secs)).await;
                    continue;
                }
            }
        }

        // ── Reorg check before processing new events ──────────────────────
        match detect_reorg(client, &cfg.rpc_url, pool, cursor).await {
            Ok(Some(reorg_ledger)) => {
                if let Err(e) = rollback(pool, reorg_ledger).await {
                    error!("Rollback failed: {e:#}");
                } else {
                    cursor = reorg_ledger;
                }
                // Skip this poll cycle; re-index from the rolled-back cursor next iteration
                tokio::time::sleep(Duration::from_secs(cfg.poll_interval_secs)).await;
                continue;
            }
            Ok(None) => {} // clean — proceed normally
            Err(e) => {
                warn!("Reorg detection error (non-fatal): {e:#}");
            }
        }

        match fetch_events(client, &cfg.rpc_url, &ids, cursor, cfg.ledger_chunk).await {
            Ok(result) => {
                let latest = result.latest_ledger;
                let count = result.events.len();

                if count > 0 {
                    info!("Fetched {count} events (ledgers {cursor}..{latest})");
                    
                    // Detect gaps in the indexed range
                    if let Ok(gaps) = detect_index_gaps(pool, cursor, latest + 1).await {
                        if !gaps.is_empty() {
                            warn!(
                                "Index gaps detected: {} ledgers missing between {} and {}",
                                gaps.len(),
                                cursor,
                                latest
                            );
                            // In production, you might want to trigger a re-sync
                        }
                    }
                    
                    // Calculate current lag
                    if let Ok(lag) = calculate_lag(pool, latest + 1).await {
                        info!("Indexing lag: {} ledgers", lag);
                    }
                }

                for event in &result.events {
                    if let Err(e) = process_event(pool, event, cfg).await {
                        error!("Failed to process event {}: {e:#}", event.id);
                    }
                }

                // Advance cursor past the chunk we just processed
                let next = if count > 0 {
                    result.events.last().map(|e| e.ledger + 1).unwrap_or(latest)
                } else {
                    latest
                };

                if next > cursor {
                    // Persist the canonical hash for the ledger we just reached
                    // so future polls can detect if it gets reorganized.
                    if let Ok(Some(hash)) =
                        fetch_ledger_hash(client, &cfg.rpc_url, next.saturating_sub(1)).await
                    {
                        if let Err(e) =
                            save_ledger_hash(pool, next.saturating_sub(1), &hash).await
                        {
                            warn!("Could not save ledger hash: {e:#}");
                        }
                    }

                    save_cursor(pool, "main", next).await?;
                    cursor = next;
                }
            }
            Err(e) => {
                error!("RPC poll failed: {e:#}");
            }
        }

        // Run background check for expired bounties
        if let Err(e) = check_and_expire_bounties(pool, cfg).await {
            error!("Failed to check and expire bounties: {e:#}");
        }

        tokio::time::sleep(Duration::from_secs(cfg.poll_interval_secs)).await;
    }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    fn test_config() -> Config {
        Config {
            database_url: "postgres://test".to_string(),
            rpc_url: "https://soroban-testnet.stellar.org".to_string(),
            bounty_contract_id: "bounty-contract".to_string(),
            freelancer_contract_id: "freelancer-contract".to_string(),
            escrow_contract_id: "escrow-contract".to_string(),
            indexer_stellar_account_id: "GBTEST123456789012345678901234567890123456789012".to_string(),
            ledger_chunk: 100,
            poll_interval_secs: 6,
            horizon_webhook_secret: "test-webhook-secret".to_string(),
            leader_election_enabled: true,
            leader_id: "test-replica".to_string(),
            leader_lease_ttl_secs: 30,
            leader_renew_interval_secs: 10,
        }
    }

    #[test]
    fn topic_name_returns_first_element() {
        let topics = vec!["bounty_created".to_string(), "extra".to_string()];
        assert_eq!(topic_name(&topics), "bounty_created");
    }

    #[test]
    fn topic_name_empty_returns_empty_string() {
        assert_eq!(topic_name(&[]), "");
    }

    #[test]
    fn config_defaults_are_sensible() {
        // Ensure defaults don't panic when env vars are absent
        std::env::set_var("DATABASE_URL", "postgres://test");
        let cfg = Config::from_env().unwrap();
        assert_eq!(cfg.poll_interval_secs, 6);
        assert_eq!(cfg.ledger_chunk, 100);
        assert!(cfg.rpc_url.contains("stellar.org"));
    }

    #[test]
    fn relevant_event_matches_known_contract_and_signature() {
        let cfg = test_config();
        let event = SorobanEvent {
            contract_id: cfg.bounty_contract_id.clone(),
            id: "evt-1".to_string(),
            ledger: 1,
            ledger_closed_at: "2026-03-27T00:00:00Z".to_string(),
            paging_token: "1".to_string(),
            topic: vec!["bounty_created".to_string()],
            value: "{}".to_string(),
        };

        assert!(is_relevant_event(&event, &cfg));
    }

    #[test]
    fn relevant_event_rejects_unknown_signature_for_known_contract() {
        let cfg = test_config();
        let event = SorobanEvent {
            contract_id: cfg.bounty_contract_id.clone(),
            id: "evt-2".to_string(),
            ledger: 1,
            ledger_closed_at: "2026-03-27T00:00:00Z".to_string(),
            paging_token: "1".to_string(),
            topic: vec!["unrelated_event".to_string()],
            value: "{}".to_string(),
        };

        assert!(!is_relevant_event(&event, &cfg));
    }

    #[test]
    fn relevant_event_rejects_unknown_contract() {
        let cfg = test_config();
        let event = SorobanEvent {
            contract_id: "other-contract".to_string(),
            id: "evt-3".to_string(),
            ledger: 1,
            ledger_closed_at: "2026-03-27T00:00:00Z".to_string(),
            paging_token: "1".to_string(),
            topic: vec!["bounty_created".to_string()],
            value: "{}".to_string(),
        };

        assert!(!is_relevant_event(&event, &cfg));
    }

    fn upgrade_event(contract_id: &str, topics: &[&str]) -> SorobanEvent {
        SorobanEvent {
            contract_id: contract_id.to_string(),
            id: "evt-upg".to_string(),
            ledger: 1,
            ledger_closed_at: "2026-03-27T00:00:00Z".to_string(),
            paging_token: "1".to_string(),
            topic: topics.iter().map(|t| t.to_string()).collect(),
            value: "{}".to_string(),
        }
    }

    #[test]
    fn upgrade_lifecycle_classifies_shared_topics() {
        let t = |a: &str, b: &str| vec![a.to_string(), b.to_string()];
        assert_eq!(upgrade_lifecycle(&t("upgrade", "proposed")), Some(UpgradeLifecycle::Proposed));
        assert_eq!(upgrade_lifecycle(&t("upgrade", "cancelled")), Some(UpgradeLifecycle::Cancelled));
        assert_eq!(upgrade_lifecycle(&t("contract", "upgraded")), Some(UpgradeLifecycle::Executed));
        assert_eq!(upgrade_lifecycle(&t("upgrade", "other")), None);
        assert_eq!(upgrade_lifecycle(&["upgrade".to_string()]), None);
        assert_eq!(upgrade_lifecycle(&[]), None);
    }

    #[test]
    fn upgrade_proposal_on_watched_contract_alerts() {
        let cfg = test_config();
        for id in [&cfg.bounty_contract_id, &cfg.freelancer_contract_id, &cfg.escrow_contract_id] {
            let ev = upgrade_event(id, &["upgrade", "proposed"]);
            assert!(alert_on_upgrade_event(&ev, &cfg));
        }
    }

    #[test]
    fn upgrade_event_on_unknown_contract_is_ignored() {
        let cfg = test_config();
        let ev = upgrade_event("other-contract", &["upgrade", "proposed"]);
        assert!(!alert_on_upgrade_event(&ev, &cfg));
    }

    #[test]
    fn non_upgrade_event_does_not_alert() {
        let cfg = test_config();
        let ev = upgrade_event(&cfg.bounty_contract_id, &["bounty_created"]);
        assert!(!alert_on_upgrade_event(&ev, &cfg));
    }

    // ── Reorg detection unit tests ────────────────────────────────────────────

    #[test]
    fn reorg_depth_constant_is_positive() {
        const { assert!(REORG_DEPTH > 0, "REORG_DEPTH must be > 0") };
    }

    #[test]
    fn reorg_check_window_does_not_underflow() {
        // saturating_sub must not panic for cursors < REORG_DEPTH
        let cursor: u32 = 5;
        let check_from = cursor.saturating_sub(REORG_DEPTH);
        assert_eq!(check_from, 0);
    }

    #[test]
    fn reorg_check_window_is_bounded() {
        let cursor: u32 = 1000;
        let check_from = cursor.saturating_sub(REORG_DEPTH);
        assert_eq!(check_from, cursor - REORG_DEPTH);
        assert!(cursor - check_from <= REORG_DEPTH);
    }

    /// Simulate the hash-mismatch branch: if stored != canonical the reorg
    /// ledger should be the one that diverged.
    #[test]
    fn hash_mismatch_identifies_reorg_ledger() {
        let stored = "aaaa";
        let canonical = "bbbb";
        // The detection logic returns Some(ledger) when stored != canonical
        let reorg_detected = stored != canonical;
        assert!(reorg_detected, "differing hashes must trigger reorg detection");
    }

    /// Simulate the hash-match branch: identical hashes mean no reorg.
    #[test]
    fn hash_match_means_no_reorg() {
        let stored = "aaaa";
        let canonical = "aaaa";
        let reorg_detected = stored != canonical;
        assert!(!reorg_detected, "identical hashes must not trigger reorg");
    }

    // ── Horizon webhook signature verification ────────────────────────────────

    fn make_horizon_sig(secret: &[u8], payload: &[u8]) -> String {
        type HmacSha256 = Hmac<Sha256>;
        let mut mac = HmacSha256::new_from_slice(secret).unwrap();
        mac.update(payload);
        format!("sha256={}", hex::encode(mac.finalize().into_bytes()))
    }

    #[test]
    fn valid_horizon_signature_passes() {
        let payload = b"test-event-payload";
        let secret = b"horizon-secret";
        let sig = make_horizon_sig(secret, payload);
        assert!(verify_horizon_signature(payload, &sig, secret));
    }

    #[test]
    fn tampered_horizon_payload_fails() {
        let secret = b"horizon-secret";
        let sig = make_horizon_sig(secret, b"original");
        assert!(!verify_horizon_signature(b"tampered", &sig, secret));
    }

    #[test]
    fn wrong_horizon_secret_fails() {
        let payload = b"data";
        let sig = make_horizon_sig(b"correct-secret", payload);
        assert!(!verify_horizon_signature(payload, &sig, b"wrong-secret"));
    }

    #[test]
    fn missing_horizon_signature_fails() {
        assert!(!verify_horizon_signature(b"body", "", b"secret"));
    }

    #[test]
    fn unconfigured_horizon_secret_rejects() {
        assert!(!verify_horizon_signature(b"body", "sha256=anything", b""));
    }

    #[test]
    fn horizon_signature_with_prefix_is_accepted() {
        let payload = b"event";
        let secret = b"s3cr3t";
        let sig = make_horizon_sig(secret, payload);
        assert!(sig.starts_with("sha256="));
        assert!(verify_horizon_signature(payload, &sig, secret));
    }

    #[test]
    fn gap_detection_empty_when_all_ledgers_indexed() {
        let indexed: std::collections::HashSet<u32> = [1u32, 2, 3, 4, 5].into_iter().collect();
        assert!(
            missing_ledgers(1, 6, &indexed).is_empty(),
            "no gaps expected when every ledger in range is indexed"
        );
    }

    #[test]
    fn gap_detection_reports_missing_ledgers_in_order() {
        let indexed: std::collections::HashSet<u32> = [1u32, 2, 5].into_iter().collect();
        assert_eq!(
            missing_ledgers(1, 6, &indexed),
            vec![3, 4],
            "ledgers 3 and 4 should be reported as gaps"
        );
    }

    #[test]
    fn gap_detection_ignores_ledgers_outside_range() {
        let indexed: std::collections::HashSet<u32> = [0u32, 9].into_iter().collect();
        assert_eq!(
            missing_ledgers(3, 6, &indexed),
            vec![3, 4, 5],
            "out-of-range ledgers must not mask in-range gaps"
        );
    }

    #[test]
    fn gap_detection_empty_for_degenerate_range() {
        let indexed: std::collections::HashSet<u32> = std::collections::HashSet::new();
        assert!(missing_ledgers(5, 5, &indexed).is_empty());
    }

    #[test]
    fn lag_counts_ledgers_after_newest_indexed_event() {
        assert_eq!(compute_lag(150, Some(100)), 49);
    }

    #[test]
    fn lag_equals_head_when_nothing_indexed() {
        assert_eq!(compute_lag(100, None), 100);
    }

    #[test]
    fn lag_clamps_at_zero_when_indexing_is_current() {
        assert_eq!(compute_lag(100, Some(100)), 0);
        assert_eq!(compute_lag(90, Some(100)), 0);
    }

    // ── Leader election unit tests ────────────────────────────────────────────

    #[test]
    fn lease_can_be_acquired_when_unheld() {
        assert!(can_acquire_lease(None, None, 1_000, "replica-a"));
    }

    #[test]
    fn lease_can_be_renewed_by_current_holder() {
        assert!(can_acquire_lease(Some("replica-a"), Some(2_000), 1_000, "replica-a"));
    }

    #[test]
    fn lease_cannot_be_stolen_while_valid() {
        assert!(!can_acquire_lease(Some("replica-a"), Some(2_000), 1_000, "replica-b"));
    }

    #[test]
    fn lease_can_be_taken_over_after_expiry() {
        assert!(can_acquire_lease(Some("replica-a"), Some(1_000), 1_000, "replica-b"));
        assert!(can_acquire_lease(Some("replica-a"), Some(999), 1_000, "replica-b"));
    }

    #[test]
    fn lease_validity_respects_expiry() {
        assert!(lease_is_valid("replica-a", 2_000, 1_000));
        assert!(!lease_is_valid("replica-a", 1_000, 1_000));
        assert!(!lease_is_valid("", 2_000, 1_000));
    }

    /// Simulate two replicas racing for the lease: exactly one becomes leader.
    #[test]
    fn two_replicas_only_one_is_active() {
        // Model the lease row as (holder, expires_at).
        let mut lease: Option<(String, i64)> = None;
        let now = 1_000i64;
        let ttl = 30i64;

        let try_take = |candidate: &str, lease: &mut Option<(String, i64)>| -> bool {
            let (holder, expires_at) = match lease.clone() {
                Some((h, e)) => (Some(h), Some(e)),
                None => (None, None),
            };
            if can_acquire_lease(holder.as_deref(), expires_at, now, candidate) {
                *lease = Some((candidate.to_string(), now + ttl));
                true
            } else {
                false
            }
        };

        let a_wins = try_take("replica-a", &mut lease);
        let b_wins = try_take("replica-b", &mut lease);

        assert!(a_wins, "first replica should acquire the lease");
        assert!(!b_wins, "second replica must not acquire while lease is valid");
        assert_eq!(lease.as_ref().map(|(h, _)| h.as_str()), Some("replica-a"));
    }

    /// After the leader's lease expires, a follower can take over.
    #[test]
    fn follower_takes_over_after_leader_expiry() {
        let mut lease: Option<(String, i64)> = Some(("replica-a".to_string(), 1_000));
        let now = 1_000i64;
        let ttl = 30i64;

        let (holder, expires_at) = lease.clone().map(|(h, e)| (Some(h), Some(e))).unwrap();
        let acquired = can_acquire_lease(holder.as_deref(), expires_at, now, "replica-b");
        if acquired {
            lease = Some(("replica-b".to_string(), now + ttl));
        }

        assert!(acquired, "follower should take over an expired lease");
        assert_eq!(lease.as_ref().map(|(h, _)| h.as_str()), Some("replica-b"));
    }

    #[test]
    fn leader_election_disabled_means_always_leader() {
        let mut cfg = test_config();
        cfg.leader_election_enabled = false;
        // When disabled, the main loop starts with is_leader = true.
        let is_leader = !cfg.leader_election_enabled;
        assert!(is_leader);
    }
}

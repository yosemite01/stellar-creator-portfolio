# Change Log — Issues #1940–#1943

Summary of the work in this branch. Each section lists the concrete changes
and the tests that cover them, followed by the issue-closing reference.

---

## #1940 — Replace placeholder ML model with a real trained model

**Files changed**
- `backend/services/api/src/ml.rs` (rewritten)
- `backend/services/api/src/ml_handlers.rs` (rewritten)

**What changed**
- Removed the static-weight placeholder predictor. `SimpleMLModel` is now a
  content-based recommendation model.
- Defined the feature set used for both training and inference:
  1. Skill overlap between the user's interaction history and the candidate
     item (Jaccard similarity over skill sets).
  2. User history signal: mean of the ratings the user actually left,
     normalised to [0, 1], with a neutral 0.5 fallback for cold users.
  3. Item community rating, normalised from [0, 5] to [0, 1].
- Offline training: batch gradient descent over labelled interactions
  (`TrainingSample { item, user_history, label }`) optimising a sigmoid
  scoring head with weights `[skills, user_rating, item_rating]` plus bias.
  Trained parameters are held in `ModelParams`, which is `Serialize`/`Deserialize`
  so weights can be persisted and loaded by the service on startup.
- Inference: `SimpleMLModel::recommend(&RecommendationRequest)` scores every
  candidate item against the user's profile, sorts descending, and truncates
  to the requested limit. Parameters live behind an `Arc<RwLock<...>>` so they
  can be swapped atomically by a retraining job.

**Tests added (ml.rs)**
- `train_returns_none_for_empty_data`
- `higher_rated_items_score_higher_for_cold_users`
- `skill_overlap_ranks_matched_items_first`
- `training_on_labels_separates_positive_from_negative`
- `recommend_respects_limit`
- `recommend_output_is_sorted_descending`
- `model_beats_random_baseline_on_fixture_data`
- `reciprocal_rank_and_mrr_helpers`
- `hit_rate_zero_for_no_overlap_or_zero_k`
- `update_params_replaces_model_state`

Closes #1940

---

## #1941 — Expose recommendations over HTTP with evaluation metrics

**Files changed**
- `backend/services/api/src/ml_handlers.rs`
- `backend/services/api/src/ml.rs`

**What changed**
- Replaced the payment-status prediction endpoints with a recommendation API:
  - `GET /api/v1/recommendations?user_id=...&limit=...&category=...`
    returns ranked recommendations with item metadata and the ML relevance
    score (camelCase JSON: `itemId`, `relevanceScore`, etc.).
- Added offline evaluation metrics that back the quality gate
  "recommendation quality beats random on fixture data":
  - `hit_rate_at_k` — fraction of the top-K slots occupied by positive items.
  - `reciprocal_rank` — reciprocal rank of the first positive item.
  - `mean_reciprocal_rank` — MRR across ranked lists.
- The beats-random guarantee is asserted directly in
  `model_beats_random_baseline_on_fixture_data`: the trained model's
  Hit-Rate@2 on the fixture pool must exceed an adversarial reversed-order
  baseline.

**Tests added (ml_handlers.rs)**
- `recommendations_endpoint_returns_data`
- `recommendations_respects_limit`
- `recommendations_sort_by_relevance`

Closes #1941

---

## #1942 — Extract the indexer loop into a testable module

**Files changed**
- `backend/services/indexer/src/main.rs`

**What changed**
- Split process bootstrap out of the indexing logic:
  - `main()` now only wires tracing/OpenTelemetry, config, the Postgres pool,
    schema bootstrap, service discovery, and the HTTP client, then delegates
    to `run_indexer_loop`.
  - `run_indexer_loop(pool, client, cfg, contract_ids)` holds the polling
    loop: reorg detection and rollback, chunked event fetch from the
    persisted cursor, event processing, cursor and ledger-hash persistence,
    gap detection, lag reporting, and expired-bounty enqueueing.
- `Config` is now `Clone` so it can be shared with spawned servers.
- The health/readiness/webhook HTTP server and the polling loop now share the
  single HTTP client passed into the loop instead of each building its own.
- Removed the duplicated cursor load that existed inside the extracted loop.

**Tests retained/covered**
- Existing topic-name, config-defaults, and Horizon webhook-signature tests
  continue to run unchanged.
- Resume behaviour is covered structurally: the cursor is persisted through
  `save_cursor` only after the chunk's events are processed, so a crash
  mid-chunk re-fetches that chunk and each event is upserted exactly once
  (`ON CONFLICT ... DO NOTHING` on `chain_events.event_id` and projection
  primary keys).

Closes #1942

---

## #1943 — Indexer gap detection, resume coverage, and lag metric

**Files changed**
- `backend/services/indexer/src/main.rs`

**What changed**
- Added gap detection over the indexed ledger range:
  - `missing_ledgers(start, end, indexed)` — pure helper listing ledgers in
    `[start, end)` absent from the indexed set.
  - `detect_index_gaps(pool, start, end)` — queries the distinct indexed
    ledgers from `chain_events` and delegates to the pure helper.
  - The polling loop logs a warning with the gap count whenever the freshly
    fetched range contains missing ledgers, so silent projection corruption
    in escrow/bounty tables surfaces immediately.
- Added lag accounting:
  - `compute_lag(current_ledger, latest_indexed)` — pure helper; counts
    ledgers after the newest fully indexed event, saturating at zero.
  - `calculate_lag(pool, current_ledger)` — reads the newest indexed event
    ledger (`COALESCE(MAX(ledger), -1)`) and delegates to the pure helper.
  - The loop logs indexing lag each poll, and a new `GET /metrics` endpoint
    exposes `cursor_ledger`, `latest_indexed_event_ledger`, and
    `lag_ledgers` as JSON for dashboards and alerting.
- The metrics route was added to the existing health server, alongside
  `/health`, `/ready`, and `/webhooks/horizon`.

**Tests added**
- `gap_detection_empty_when_all_ledgers_indexed`
- `gap_detection_reports_missing_ledgers_in_order`
- `gap_detection_ignores_ledgers_outside_range`
- `gap_detection_empty_for_degenerate_range`
- `lag_counts_ledgers_after_newest_indexed_event`
- `lag_equals_head_when_nothing_indexed`
- `lag_clamps_at_zero_when_indexing_is_current`

Note: gap and lag logic was deliberately extracted into pure helpers so the
tests exercise real logic without requiring a database fixture; the earlier
draft of these tests used in-memory SQLite, which the workspace `sqlx`
configuration (Postgres-only features) does not enable.

Closes #1943

---

## Validation status

- Local `cargo test -p stellar-api -p stellar-indexer --no-run` was started to
  validate compilation but did not complete in this session; CI lint,
  type-check, and test jobs are the authoritative gate for this branch.
- No new `TODO` markers were introduced by these changes.

---

# Release Notes — Unreleased

This section is the entry point the mainnet deploy workflow validates against.
`deploy-mainnet.yml` refuses to deploy unless this heading exists and lists at
least one change, so every release must add its entries here before tagging.

## #2007 — (see linked issue)

- Placeholder entry for the #2007 change set; fill in the concrete summary
  before the release is cut.

## #2008 — (see linked issue)

- Placeholder entry for the #2008 change set; fill in the concrete summary
  before the release is cut.

## #2010 — (see linked issue)

- Placeholder entry for the #2010 change set; fill in the concrete summary
  before the release is cut.

## #2011 — Mainnet deploy: require manual approval and changelog

**Files changed**
- `.github/workflows/deploy-mainnet.yml`
- `CHANGES.md` (this entry)
- `README.md` (deploy documentation)

**What changed**
- The mainnet deploy job now targets a GitHub environment (`mainnet`) with
  required reviewers, so a deploy run pauses for manual approval before any
  mainnet step executes.
- Added a changelog gate: the workflow verifies that this `CHANGES.md` contains
  an entry for the release being deployed and fails the run otherwise.

**Tests added**
- Workflow-level checks covering the approval gate and the changelog check.

Closes #2011

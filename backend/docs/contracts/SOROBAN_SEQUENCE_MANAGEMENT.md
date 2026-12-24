# Soroban Transaction Sequence-Number Management

Single canonical doc — replaces three previous, overlapping copies
(`docs/SOROBAN_NONCE_FIX_SUMMARY.md`, `docs/SOROBAN_SEQUENCE_MANAGEMENT_GUIDE.md`,
`docs/SOROBAN_SOLUTION_OVERVIEW.md`).

**Status**: the building blocks below exist and are unit-tested in isolation, but **nothing in the application calls them to submit transactions**. `enqueueTransaction` in `transaction-queue-drainer.ts` has no caller outside `lib/soroban/`, and `startDrainer()` is not called from any server bootstrap (there is no `instrumentation.ts`). The only consumer is `hooks/useRpcHealth.ts`, which reads `getRpcAttemptLog` for display.

## Problem

Under concurrent load, multiple requests against the same account can fetch
the same Soroban sequence number, so every submission but one fails with
"bad sequence number" — there's no shared coordination, retry, or queue.

## What exists in `lib/soroban/`

### `sequence-manager.ts` (consolidated in #1728)

A single Redis-backed allocator replaces the earlier v1 class and v2 pool (`sequence-manager-v2.ts` no longer exists):

- `allocateSequence(accountId, fetchNetwork?)` seeds `soroban:sequence:<accountId>` from the network sequence once (`SET NX`), then hands out values with `INCR`, so concurrent callers never get the same number.
- Without Redis it falls back to a per-process, in-memory monotonic counter (not safe across instances).
- `SequenceManager` / `getSequenceManager(accountId).getNextSequence()` and `acquireSequence()` are thin wrappers over `allocateSequence`.
- `markSequenceUsed`, `releaseSequenceBack` and `purgeStaleReservations` are kept for the drainer's API but are no-ops.

### `transaction-queue.ts`

In-memory, per-account `TransactionQueue` (`getTransactionQueue(accountId).enqueue(contractId, method, args)`), processed sequentially with retry and backoff (`backoffMs`), plus RPC health probing and the `getRpcAttemptLog` used by `useRpcHealth`.

### `transaction-queue-drainer.ts` (#838)

Database-backed queue over the `TransactionQueue` table:

- `startDrainer()` / `stopDrainer()` run `drainerTick()` every 100 ms, up to 20 transactions per tick, one in-flight transaction per account.
- Up to 5 attempts per transaction; `recoverStaleTransactions()` resets rows stuck in submitting.
- `setDrainerSigner(resolver)` must be called so the drainer can sign for an account.

```typescript
import { enqueueTransaction, startDrainer } from '@/lib/soroban/transaction-queue-drainer';

startDrainer();
const id = await enqueueTransaction({ accountId, contractId, method, args });
```

## Database schema

Tables added in [`prisma/migrations/20260530110000_add_soroban_sequence_management/`](../../../prisma/migrations/20260530110000_add_soroban_sequence_management/). `TransactionQueue` is used by the drainer; `SequenceLock` is no longer used by the Redis allocator.

```sql
CREATE TABLE "SequenceLock" (
  "accountId" TEXT PRIMARY KEY,
  "lockedBy" TEXT,
  "lockedAt" TIMESTAMP,
  "expiresAt" TIMESTAMP,
  "sequence" BIGINT,
  "updatedAt" TIMESTAMP
);

CREATE TABLE "TransactionQueue" (
  "id" TEXT PRIMARY KEY,
  "accountId" TEXT,
  "contractId" TEXT,
  "method" TEXT,
  "args" JSONB,
  "status" TEXT,
  "sequence" BIGINT,
  "txHash" TEXT,
  "error" TEXT,
  "attempts" INTEGER,
  "maxAttempts" INTEGER,
  "createdAt" TIMESTAMP,
  "submittedAt" TIMESTAMP,
  "confirmedAt" TIMESTAMP
);

CREATE TABLE "SorobanTransaction" (
  "id" TEXT PRIMARY KEY,
  "accountId" TEXT,
  "contractId" TEXT,
  "method" TEXT,
  "sequence" BIGINT,
  "txHash" TEXT UNIQUE,
  "status" TEXT,
  "gasUsed" BIGINT,
  "result" JSONB,
  "error" TEXT,
  "submittedAt" TIMESTAMP,
  "confirmedAt" TIMESTAMP
);
```

## What's left to do

1. Decide between the in-memory `TransactionQueue` and the database-backed drainer for real submissions.
2. Call it from the contract-invocation path, wherever the app currently submits Soroban transactions directly.
3. If using the drainer, call `setDrainerSigner()` and `startDrainer()` on server boot.
4. [`load-tests/sequence-collision.test.js`](../../../load-tests/sequence-collision.test.js) (50 concurrent submissions, target >20 tx/s, no collisions) POSTs to `/api/soroban/enqueue`, which does not exist in `app/` yet. It fails until steps 2 and 3 land and that route is added.

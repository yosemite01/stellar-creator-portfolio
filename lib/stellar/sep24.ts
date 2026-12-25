/**
 * lib/stellar/sep24.ts
 *
 * SEP-24 interactive deposit/withdraw client (Issue #1393).
 *
 * The earlier SEP-24 UI components were TODO stubs that never contacted an
 * anchor; this module is the real client.
 *
 * SEP-24 is a three-part protocol and this module covers all three:
 *
 *   1. **Discovery** — read the anchor's `TRANSFER_SERVER` from its
 *      `stellar.toml`, so a caller supplies a domain rather than hard-coding
 *      an endpoint that can move.
 *   2. **Initiation** — `POST /transactions/{deposit,withdraw}/interactive`,
 *      which returns a URL the user completes in a popup.
 *   3. **Polling** — `GET /transaction?id=…` until the status is terminal.
 *
 * The third part is the one that is easy to skip and impossible to omit: the
 * anchor does its work out of band, so the popup closing tells you nothing
 * about whether the transfer happened.
 *
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0024.md
 */

/** Terminal and non-terminal statuses SEP-24 defines for a transaction. */
export type Sep24Status =
  | 'incomplete'
  | 'pending_user_transfer_start'
  | 'pending_user_transfer_complete'
  | 'pending_external'
  | 'pending_anchor'
  | 'pending_stellar'
  | 'pending_trust'
  | 'pending_user'
  | 'completed'
  | 'refunded'
  | 'expired'
  | 'no_market'
  | 'too_small'
  | 'too_large'
  | 'error';

/**
 * Statuses after which polling must stop.
 *
 * `refunded`, `expired` and the `too_small`/`too_large`/`no_market` rejections
 * are terminal too. Treating only `completed` and `error` as terminal is the
 * bug that leaves a flow spinning forever on a transfer the anchor has already
 * given up on.
 */
const TERMINAL_STATUSES: ReadonlySet<Sep24Status> = new Set<Sep24Status>([
  'completed',
  'refunded',
  'expired',
  'no_market',
  'too_small',
  'too_large',
  'error',
]);

export function isTerminalStatus(status: Sep24Status): boolean {
  return TERMINAL_STATUSES.has(status);
}

/** True when a terminal status means the transfer succeeded. */
export function isSuccessStatus(status: Sep24Status): boolean {
  return status === 'completed';
}

/**
 * Per-transaction polling backoff schedule.
 *
 * Polling an anchor at a fixed short interval burns through its rate limits
 * for a transfer that may take minutes to settle. The interval starts at
 * `baseMs` and doubles on each poll, capped at `maxMs`, so a long-running
 * transaction settles into a slow, cheap poll cadence.
 */
export interface PollBackoffOptions {
  /** Initial delay before the first poll, in milliseconds. */
  baseMs?: number;
  /** Upper bound on the delay between polls, in milliseconds. */
  maxMs?: number;
  /** Multiplier applied to the delay after each poll. */
  factor?: number;
}

const DEFAULT_BACKOFF_BASE_MS = 2_000;
const DEFAULT_BACKOFF_MAX_MS = 60_000;
const DEFAULT_BACKOFF_FACTOR = 2;

/**
 * Computes the delay before the next poll for a transaction that has been
 * polled `attempt` times (0-based). Attempt 0 returns `baseMs`; each
 * subsequent attempt multiplies by `factor`, capped at `maxMs`.
 */
export function nextPollDelayMs(
  attempt: number,
  options: PollBackoffOptions = {},
): number {
  const baseMs = options.baseMs ?? DEFAULT_BACKOFF_BASE_MS;
  const maxMs = options.maxMs ?? DEFAULT_BACKOFF_MAX_MS;
  const factor = options.factor ?? DEFAULT_BACKOFF_FACTOR;
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const delay = baseMs * Math.pow(factor, safeAttempt);
  return Math.min(delay, maxMs);
}

/**
 * Human-readable instructions for a status, so the form can render a clear
 * message instead of a raw protocol token. `pending_user_transfer_start` is
 * the one that most needs this: the anchor is waiting on the user to send
 * funds out of band, and without instructions the flow looks stuck.
 */
export function describeStatus(status: Sep24Status): string {
  switch (status) {
    case 'incomplete':
      return 'The anchor needs more information to continue.';
    case 'pending_user_transfer_start':
      return 'Send the funds to the anchor using the instructions in the anchor window to continue.';
    case 'pending_user_transfer_complete':
      return 'Waiting for the anchor to confirm receipt of your funds.';
    case 'pending_external':
      return 'Waiting for the external payment network to confirm the transfer.';
    case 'pending_anchor':
      return 'The anchor is processing your transaction.';
    case 'pending_stellar':
      return 'Waiting for the Stellar network to confirm the transaction.';
    case 'pending_trust':
      return 'Add a trustline for the asset to continue.';
    case 'pending_user':
      return 'The anchor is waiting on you to complete a step in the anchor window.';
    case 'completed':
      return 'Transaction completed.';
    case 'refunded':
      return 'The transaction was refunded by the anchor.';
    case 'expired':
      return 'The transaction expired before it was completed.';
    case 'no_market':
      return 'The anchor has no market for this asset pair.';
    case 'too_small':
      return 'The amount is below the anchor\u2019s minimum.';
    case 'too_large':
      return 'The amount is above the anchor\u2019s maximum.';
    case 'error':
      return 'The anchor reported an error for this transaction.';
    default:
      return 'Unknown transaction status.';
  }
}

export interface Sep24Transaction {
  id: string;
  kind: 'deposit' | 'withdrawal';
  status: Sep24Status;
  amount_in?: string;
  amount_out?: string;
  amount_fee?: string;
  stellar_transaction_id?: string;
  external_transaction_id?: string;
  message?: string;
  started_at?: string;
  completed_at?: string;
  refunded?: boolean;
  more_info_url?: string;
}

export interface InteractiveResponse {
  /** Always "interactive_customer_info_needed" for SEP-24. */
  type: string;
  /** The URL to open for the user to complete the flow. */
  url: string;
  /** Anchor's transaction id, used for polling. */
  id: string;
}

/** Raised for any anchor-side failure, carrying the status code. */
export class Sep24Error extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'Sep24Error';
  }
}

const DEFAULT_TIMEOUT_MS = 15_000;

/** `fetch` with a timeout, so a hung anchor cannot hang the caller forever. */
async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads `TRANSFER_SERVER` out of an anchor's `stellar.toml`.
 *
 * Parsed with a targeted regex rather than a TOML library: this needs exactly
 * one top-level key, and adding a parser dependency to read one line is not a
 * trade worth making. `TRANSFER_SERVER_SEP0024` wins when present — SEP-24
 * defines it as the override for anchors that run separate SEP-6 and SEP-24
 * endpoints, and picking the wrong one sends the request to an API that speaks
 * a different protocol.
 */
export async function discoverTransferServer(homeDomain: string): Promise<string> {
  const domain = homeDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const tomlUrl = `https://${domain}/.well-known/stellar.toml`;

  const response = await fetchWithTimeout(tomlUrl);
  if (!response.ok) {
    throw new Sep24Error(
      `Could not read stellar.toml from ${domain}`,
      response.status,
    );
  }

  const toml = await response.text();
  const read = (key: string) =>
    toml.match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]+)"`, 'm'))?.[1];

  const transferServer = read('TRANSFER_SERVER_SEP0024') ?? read('TRANSFER_SERVER');
  if (!transferServer) {
    throw new Sep24Error(`${domain} does not advertise a SEP-24 TRANSFER_SERVER`);
  }

  return transferServer.replace(/\/+$/, '');
}

export interface StartInteractiveParams {
  transferServer: string;
  kind: 'deposit' | 'withdraw';
  assetCode: string;
  account: string;
  /** SEP-10 JWT. SEP-24 requires authentication for interactive endpoints. */
  authToken: string;
  amount?: string;
  lang?: string;
  /** Extra anchor-specific fields, passed through untouched. */
  extra?: Record<string, string>;
}

/**
 * Requests the interactive URL from the anchor.
 *
 * Sent as JSON. SEP-24 permits both JSON and multipart; JSON is used here
 * because multipart exists for file uploads (KYC documents), which the
 * interactive flow handles in its own popup rather than through this call.
 */
export async function startInteractiveFlow(
  params: StartInteractiveParams,
): Promise<InteractiveResponse> {
  const { transferServer, kind, assetCode, account, authToken, amount, lang, extra } =
    params;

  const endpoint = `${transferServer}/transactions/${kind}/interactive`;

  const body: Record<string, string> = {
    asset_code: assetCode,
    account,
    ...(amount ? { amount } : {}),
    ...(lang ? { lang } : {}),
    ...extra,
  };

  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    // Anchors put the reason in an `error` field; surfacing it beats a bare
    // status code, since "asset not supported" and "KYC required" need
    // completely different responses from the user.
    let detail = `Anchor rejected the ${kind} request (${response.status})`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload.error) detail = payload.error;
    } catch {
      // Non-JSON error body — keep the status-code message.
    }
    throw new Sep24Error(detail, response.status);
  }

  const payload = (await response.json()) as Partial<InteractiveResponse>;
  if (!payload.url || !payload.id) {
    throw new Sep24Error('Anchor response is missing `url` or `id`');
  }

  return { type: payload.type ?? 'interactive_customer_info_needed', url: payload.url, id: payload.id };
}

export interface PollTransactionParams {
  transferServer: string;
  transactionId: string;
  authToken: string;
  /** Called after each poll with the latest transaction snapshot. */
  onUpdate?: (transaction: Sep24Transaction) => void;
  /** Backoff configuration; defaults to 2s base, 60s cap, factor 2. */
  backoff?: PollBackoffOptions;
  /** Optional abort signal to cancel polling early. */
  signal?: AbortSignal;
}

/**
 * Polls `GET /transaction?id=…` until the transaction reaches a terminal
 * status, applying per-transaction exponential backoff between polls.
 *
 * Stops immediately on `completed`, `error`, `refunded` (and the other
 * terminal statuses) so a finished transfer never keeps consuming the
 * anchor's rate limit.
 */
export async function pollTransaction(
  params: PollTransactionParams,
): Promise<Sep24Transaction> {
  const { transferServer, transactionId, authToken, onUpdate, backoff, signal } =
    params;

  const endpoint = `${transferServer}/transaction?id=${encodeURIComponent(transactionId)}`;
  let attempt = 0;

  for (;;) {
    if (signal?.aborted) {
      throw new Sep24Error('Polling was aborted');
    }

    const response = await fetchWithTimeout(endpoint, {
      headers: { Authorization: `Bearer ${authToken}` },
    });

    if (!response.ok) {
      throw new Sep24Error(
        `Could not fetch transaction ${transactionId}`,
        response.status,
      );
    }

    const payload = (await response.json()) as {
      transaction?: Sep24Transaction;
    };
    const transaction = payload.transaction;
    if (!transaction) {
      throw new Sep24Error(`Anchor returned no transaction for ${transactionId}`);
    }

    onUpdate?.(transaction);

    if (isTerminalStatus(transaction.status)) {
      return transaction;
    }

    const delay = nextPollDelayMs(attempt, backoff);
    attempt += 1;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, delay);
      if (signal) {
        const onAbort = () => {
          clearTimeout(timer);
          reject(new Sep24Error('Polling was aborted'));
        };
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }
}

/** Fetches one transaction's current state. */
export async function fetchTransaction(params: {
  transferServer: string;
  id: string;
  authToken: string;
}): Promise<Sep24Transaction> {
  const url = `${params.transferServer}/transaction?id=${encodeURIComponent(params.id)}`;

  const response = await fetchWithTimeout(url, {
    headers: { Authorization: `Bearer ${params.authToken}` },
  });

  if (!response.ok) {
    throw new Sep24Error(
      `Could not read transaction ${params.id} (${response.status})`,
      response.status,
    );
  }

  const payload = (await response.json()) as { transaction?: Sep24Transaction };
  if (!payload.transaction) {
    throw new Sep24Error('Anchor response is missing `transaction`');
  }

  return payload.transaction;
}

/** Fixed-interval polling options used by the SEP-24 form and sep24-service. */
export interface PollOptions {
  transferServer: string;
  id: string;
  authToken: string;
  /** Called on every successful poll, including the first. */
  onUpdate?: (transaction: Sep24Transaction) => void;
  /** Milliseconds between polls. Defaults to 3s. */
  intervalMs?: number;
  /**
   * Overall poll budget. When it runs out the last known (non-terminal)
   * transaction is returned rather than rejecting: the transfer may still
   * complete, so the caller needs "unresolved", not "failed".
   */
  timeoutMs?: number;
  /** Consecutive read failures tolerated before giving up. Defaults to 3. */
  maxConsecutiveFailures?: number;
  /** Abort signal so a closed popup can stop the loop. */
  signal?: AbortSignal;
}

/**
 * Polls a transaction at a fixed interval until it reaches a terminal status.
 * A terminal-but-failed status (e.g. `expired`) resolves so the caller can
 * render the anchor's own reason. Transient read failures (an anchor briefly
 * 5xx-ing) are ridden out; only `maxConsecutiveFailures` in a row reject.
 * See {@link pollTransaction} for the exponential-backoff variant.
 */
export async function pollUntilTerminal(options: PollOptions): Promise<Sep24Transaction> {
  const {
    transferServer,
    id,
    authToken,
    onUpdate,
    intervalMs = 3_000,
    timeoutMs,
    maxConsecutiveFailures = 3,
    signal,
  } = options;
  const deadline = timeoutMs !== undefined ? Date.now() + timeoutMs : Infinity;
  let last: Sep24Transaction | null = null;
  let failures = 0;

  for (;;) {
    if (signal?.aborted) throw new Sep24Error('Polling aborted');

    try {
      last = await fetchTransaction({ transferServer, id, authToken });
      failures = 0;
      onUpdate?.(last);
      if (isTerminalStatus(last.status)) return last;
    } catch (err) {
      failures += 1;
      if (failures >= maxConsecutiveFailures) throw err;
    }

    if (Date.now() + intervalMs > deadline) {
      if (last) return last;
      throw new Sep24Error(`Polling timed out for transaction ${id}`);
    }

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, intervalMs);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new Sep24Error('Polling aborted'));
        },
        { once: true },
      );
    });
  }
}

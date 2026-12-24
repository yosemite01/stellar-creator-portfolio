import { sep24 } from '@/lib/stellar/sep24';
import { prisma } from '@/lib/prisma';
import type { Sep24Status } from '@/lib/generated/prisma/client';

const TERMINAL_STATES = new Set<string>(['completed', 'error', 'refunded']);

const BASE_INTERVAL_MS = 5_000;
const MAX_INTERVAL_MS = 5 * 60_000;
const BACKOFF_FACTOR = 2;

interface PollState {
  attempts: number;
  nextPollAt: number;
}

const pollState = new Map<string, PollState>();

export function isTerminalState(status: string): boolean {
  return TERMINAL_STATES.has(status.toLowerCase());
}

export function computeNextInterval(attempts: number): number {
  const interval = BASE_INTERVAL_MS * Math.pow(BACKOFF_FACTOR, attempts);
  return Math.min(interval, MAX_INTERVAL_MS);
}

export function resetPollState(transactionId: string): void {
  pollState.delete(transactionId);
}

export function getPollState(transactionId: string): PollState | undefined {
  return pollState.get(transactionId);
}

async function pollTransaction(transactionId: string): Promise<void> {
  const state = pollState.get(transactionId) ?? { attempts: 0, nextPollAt: 0 };
  const now = Date.now();

  if (now < state.nextPollAt) {
    return;
  }

  const transaction = await prisma.sep24Transaction.findUnique({
    where: { id: transactionId },
  });

  if (!transaction) {
    pollState.delete(transactionId);
    return;
  }

  if (isTerminalState(transaction.status)) {
    pollState.delete(transactionId);
    return;
  }

  try {
    const updated = await sep24.getTransaction(transaction.anchorTransactionId);

    if (updated && updated.status !== transaction.status) {
      await prisma.sep24Transaction.update({
        where: { id: transactionId },
        data: { status: updated.status },
      });
    }

    if (updated && isTerminalState(updated.status)) {
      pollState.delete(transactionId);
      return;
    }

    state.attempts += 1;
    state.nextPollAt = Date.now() + computeNextInterval(state.attempts);
    pollState.set(transactionId, state);
  } catch (error) {
    state.attempts += 1;
    state.nextPollAt = Date.now() + computeNextInterval(state.attempts);
    pollState.set(transactionId, state);
    console.error(`[sep24-poller] failed to poll ${transactionId}:`, error);
  }
}

export async function runSep24Poller(): Promise<void> {
  const pending = await prisma.sep24Transaction.findMany({
    where: {
      status: { notIn: Array.from(TERMINAL_STATES) as Sep24Status[] },
    },
    select: { id: true },
  });

  for (const { id } of pending) {
    await pollTransaction(id);
  }
}

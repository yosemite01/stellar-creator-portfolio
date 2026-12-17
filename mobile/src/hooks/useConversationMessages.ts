/**
 * useConversationMessages — message history for one conversation from
 * `GET /api/messages` (issue #1922), via the shared API client.
 *
 * Backed by `useOfflineData`, so the last loaded history is cached in the
 * offline store and shown (flagged stale) when the device is offline.
 */
import { useCallback } from 'react';
import { apiClient, type MessagePayload } from '../services/ApiClient';
import { useOfflineData } from './useOfflineData';

export interface ChatMessage {
  id: string;
  text: string;
  senderId: string;
  senderName: string;
  timestamp: Date;
  status: 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  /** True when the body is end-to-end encrypted and no plaintext is available. */
  encrypted?: boolean;
}

export const ENCRYPTED_PLACEHOLDER = 'Encrypted message';

const STATUSES: ChatMessage['status'][] = ['sending', 'sent', 'delivered', 'read', 'failed'];

/** Map an API message to the screen's shape, oldest first ordering is applied by the caller. */
export function toChatMessage(
  payload: MessagePayload,
  currentUserId: string,
  recipientName: string,
): ChatMessage {
  const plain = payload.metadata?.plainText;
  const hasText = typeof plain === 'string' && plain.length > 0;
  const mine = payload.senderId === currentUserId;
  let status: ChatMessage['status'] = STATUSES.includes(payload.status as ChatMessage['status'])
    ? (payload.status as ChatMessage['status'])
    : 'sent';
  if (mine && payload.readBy?.some((id) => id !== currentUserId)) status = 'read';
  return {
    id: payload.id,
    text: hasText ? (plain as string) : ENCRYPTED_PLACEHOLDER,
    senderId: payload.senderId,
    senderName: mine ? 'You' : recipientName,
    timestamp: new Date(payload.createdAt),
    status,
    encrypted: !hasText,
  };
}

export async function fetchConversation(
  threadId: string,
  currentUserId: string,
  recipientName: string,
): Promise<ChatMessage[]> {
  const { messages } = await apiClient.getMessages({ threadId, limit: 100 });
  // API returns newest first; the chat list renders oldest first.
  return messages
    .map((m) => toChatMessage(m, currentUserId, recipientName))
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
}

export function useConversationMessages(
  threadId: string,
  currentUserId: string,
  recipientName: string,
) {
  const fetcher = useCallback(
    () => fetchConversation(threadId, currentUserId, recipientName),
    [threadId, currentUserId, recipientName],
  );
  const result = useOfflineData<ChatMessage[]>(`messages:${threadId}`, fetcher, {
    ttlMs: 60 * 1000,
  });
  // The offline cache round-trips through JSON; restore Date objects.
  const messages = result.data?.map((m) => ({ ...m, timestamp: new Date(m.timestamp) })) ?? null;
  return { ...result, messages };
}

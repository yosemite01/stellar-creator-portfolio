/** Route: /(app)/messages?conversationId=&recipientId=&recipientName= — chat (from a creator profile or Home). */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MessagingScreen } from '../../src/screens/MessagingScreen';
import { useAuthStore } from '../../src/store/authStore';

export default function MessagesRoute() {
  const router = useRouter();
  const userId = useAuthStore((state) => state.user?.id);
  const { conversationId, recipientId, recipientName } = useLocalSearchParams<{
    conversationId?: string;
    recipientId?: string;
    recipientName?: string;
  }>();
  return (
    <MessagingScreen
      conversationId={conversationId ?? 'inbox'}
      recipientId={recipientId}
      currentUserId={userId ?? 'me'}
      recipientName={recipientName ?? 'Messages'}
      onBack={router.back}
    />
  );
}

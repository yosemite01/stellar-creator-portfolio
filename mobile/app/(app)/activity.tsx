/** Route: /(app)/activity — activity timeline (linked from Home). */
import { useRouter } from 'expo-router';
import { ActivityScreen } from '../../src/screens/ActivityScreen';
import { ROUTES } from '../../src/constants/routes';

export default function ActivityRoute() {
  const router = useRouter();
  return (
    <ActivityScreen
      onOpenBounty={(id) => router.push({ pathname: ROUTES.APP.BOUNTY, params: { id } })}
      onOpenConversation={(conversationId) =>
        router.push({
          pathname: ROUTES.APP.MESSAGES,
          params: { conversationId, recipientName: conversationId },
        })
      }
    />
  );
}

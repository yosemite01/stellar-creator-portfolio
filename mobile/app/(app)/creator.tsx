/** Route: /(app)/creator?id= — a creator's profile (from the directory and Explore). */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CreatorProfileScreen } from '../../src/screens/CreatorProfileScreen';
import { ROUTES } from '../../src/constants/routes';

export default function CreatorRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <CreatorProfileScreen
      creatorId={id}
      onBack={router.back}
      onMessage={(creatorId) =>
        router.push({
          pathname: ROUTES.APP.MESSAGES,
          params: { conversationId: creatorId, recipientName: creatorId },
        })
      }
    />
  );
}

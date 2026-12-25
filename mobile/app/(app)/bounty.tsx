/** Route: /(app)/bounty?id= — a single bounty's details (from Activity). */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { DetailsView } from '../../src/screens/DetailsView';

export default function BountyRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <DetailsView itemId={id} onBack={router.back} />;
}

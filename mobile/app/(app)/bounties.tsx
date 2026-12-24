/** Route: /(app)/bounties — full bounty list (linked from Home and Explore). */
import { useRouter } from 'expo-router';
import { BountyListScreen } from '../../src/screens/BountyListScreen';

export default function BountiesRoute() {
  const router = useRouter();
  return <BountyListScreen onBack={router.back} />;
}

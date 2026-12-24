/** Route: /(app)/creators — creator / freelancer directory (linked from Home and Explore). */
import { useRouter } from 'expo-router';
import { FreelancerDirectoryScreen } from '../../src/screens/FreelancerDirectoryScreen';
import { ROUTES } from '../../src/constants/routes';

export default function CreatorsRoute() {
  const router = useRouter();
  return (
    <FreelancerDirectoryScreen
      onBack={router.back}
      onSelectFreelancer={(id) => router.push({ pathname: ROUTES.APP.CREATOR, params: { id } })}
    />
  );
}

import { OnboardingWizard } from '@/components/onboarding/onboarding-wizard';
import { getOnboardingProgress } from '@/lib/onboarding-progress';

export const metadata = {
  title: 'Onboarding | Tamgora Creators',
  description: 'Complete your profile setup',
};

/** Onboarding route — renders the multi-step `OnboardingWizard` for a new user's profile setup. */
export default async function OnboardingPage() {
  const progress = await getOnboardingProgress();

  return (
    <OnboardingWizard
      initialStep={progress?.currentStep ?? 0}
      initialSkippedSteps={progress?.skippedSteps ?? []}
    />
  );
}

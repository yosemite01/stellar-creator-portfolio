'use client';

import dynamic from 'next/dynamic';
import { useTour } from '@/hooks/useTour';

// The overlay (and framer-motion) is only fetched when a tour actually opens.
const TourOverlay = dynamic(
  () => import('@/components/tour/tour-overlay').then((m) => m.TourOverlay),
  { ssr: false },
);

export function OnboardingTour() {
  const {
    isOpen,
    currentStep,
    currentStepData,
    next,
    previous,
    skip,
    complete,
    totalSteps,
  } = useTour();

  if (!currentStepData || !isOpen) {
    return null;
  }

  return (
    <TourOverlay
      isOpen={isOpen}
      targetSelector={currentStepData.targetSelector}
      title={currentStepData.title}
      description={currentStepData.description}
      step={currentStep + 1}
      totalSteps={totalSteps}
      onNext={next}
      onPrevious={previous}
      onSkip={skip}
      onComplete={complete}
    />
  );
}

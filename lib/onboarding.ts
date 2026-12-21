import { z } from 'zod';

export const ONBOARDING_STEPS = [
  'welcome',
  'profile',
  'portfolio',
  'review',
  'complete',
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const onboardingStepSchema = z.enum(ONBOARDING_STEPS);

export const onboardingProgressSchema = z.object({
  currentStep: onboardingStepSchema,
  skippedSteps: z.array(onboardingStepSchema).default([]),
  completed: z.boolean().default(false),
});

export type OnboardingProgress = z.infer<typeof onboardingProgressSchema>;

export const updateOnboardingProgressSchema = z.object({
  currentStep: onboardingStepSchema.optional(),
  skipStep: onboardingStepSchema.optional(),
  completed: z.boolean().optional(),
});

export type UpdateOnboardingProgressInput = z.infer<
  typeof updateOnboardingProgressSchema
>;

export const DEFAULT_ONBOARDING_PROGRESS: OnboardingProgress = {
  currentStep: 'welcome',
  skippedSteps: [],
  completed: false,
};

export function normalizeOnboardingProgress(
  input: unknown,
): OnboardingProgress {
  const parsed = onboardingProgressSchema.safeParse(input);
  return parsed.success ? parsed.data : { ...DEFAULT_ONBOARDING_PROGRESS };
}

export function applyOnboardingProgressUpdate(
  current: OnboardingProgress,
  update: UpdateOnboardingProgressInput,
): OnboardingProgress {
  const skippedSteps = new Set(current.skippedSteps);

  if (update.skipStep) {
    skippedSteps.add(update.skipStep);
  }

  const nextStep = update.currentStep ?? current.currentStep;
  const completed = update.completed ?? current.completed;

  return {
    currentStep: nextStep,
    skippedSteps: Array.from(skippedSteps),
    completed,
  };
}

export function getResumeStep(progress: OnboardingProgress): OnboardingStep {
  if (progress.completed) {
    return 'complete';
  }
  return progress.currentStep;
}

export function getNextOnboardingStep(
  step: OnboardingStep,
): OnboardingStep | null {
  const index = ONBOARDING_STEPS.indexOf(step);
  if (index === -1 || index === ONBOARDING_STEPS.length - 1) {
    return null;
  }
  return ONBOARDING_STEPS[index + 1];
}

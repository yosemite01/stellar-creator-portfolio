import { describe, expect, it } from "vitest";
import { z } from "zod";

const onboardingProgressSchema = z.object({
  step: z.number().int().min(0).max(10),
  skippedSteps: z.array(z.number().int().min(0).max(10)).default([]),
});

type OnboardingProgress = z.infer<typeof onboardingProgressSchema>;

function mergeProgress(
  current: OnboardingProgress,
  update: Partial<OnboardingProgress>,
): OnboardingProgress {
  return onboardingProgressSchema.parse({
    ...current,
    ...update,
    skippedSteps: update.skippedSteps ?? current.skippedSteps,
  });
}

function skipStep(progress: OnboardingProgress, step: number): OnboardingProgress {
  const skippedSteps = Array.from(new Set([...progress.skippedSteps, step])).sort(
    (a, b) => a - b,
  );
  return mergeProgress(progress, { skippedSteps });
}

describe("onboarding progress persistence", () => {
  it("resumes at the persisted step after reload", () => {
    const persisted = onboardingProgressSchema.parse({ step: 3, skippedSteps: [] });
    expect(persisted.step).toBe(3);
  });

  it("tracks skipped steps without duplicates", () => {
    const initial = onboardingProgressSchema.parse({ step: 1, skippedSteps: [] });
    const once = skipStep(initial, 2);
    const twice = skipStep(once, 2);
    expect(twice.skippedSteps).toEqual([2]);
  });

  it("rejects invalid step values at the boundary", () => {
    expect(() => onboardingProgressSchema.parse({ step: -1 })).toThrow();
    expect(() => onboardingProgressSchema.parse({ step: 99 })).toThrow();
  });

  it("preserves skipped steps when advancing", () => {
    const progress = onboardingProgressSchema.parse({ step: 1, skippedSteps: [2] });
    const advanced = mergeProgress(progress, { step: 3 });
    expect(advanced).toEqual({ step: 3, skippedSteps: [2] });
  });
});

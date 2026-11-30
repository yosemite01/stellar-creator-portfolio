/**
 * Bounty recommendations for a creator.
 *
 * Candidate bounties are open, not past their deadline, not the creator's
 * own, not already applied to and not dismissed through feedback. Their
 * tags and the creator's skills are first mapped onto canonical skill names
 * (built-in taxonomy aliases plus admin-managed SkillSynonym rows), so
 * "ts" on a bounty matches "TypeScript" on a profile. Ranking uses the
 * existing matching engine with the creator's deterministic A/B strategy,
 * and feedback is stored in MatchFeedback for the strategy insights.
 */
import type { PrismaClient } from '@/lib/generated/prisma/client';
import { z } from 'zod';
import {
  assignStrategy,
  rankBountiesForCreator,
  type BountyFeatures,
  type CreatorFeatures,
} from '@/lib/matching-engine';
import { SKILLS_TAXONOMY } from '@/lib/skills-taxonomy';
import { HttpError } from '@/server/api/http';

type Db = PrismaClient;

export const MAX_CANDIDATES = 300;
export const FEEDBACK_MODE = 'FOR_CREATOR';

export const recommendationFeedbackSchema = z
  .object({
    bountyId: z.string().trim().min(1).max(64),
    helpful: z.boolean(),
    score: z.number().min(0).max(100).optional(),
  })
  .strict();

/** lower-cased alias or name -> canonical display name */
export type SkillCanonicalizer = (term: string) => string;

export function buildCanonicalizer(
  synonyms: Array<{ skillId: string; synonym: string }> = [],
): SkillCanonicalizer {
  const map = new Map<string, string>();
  const byId = new Map<string, string>();
  for (const s of SKILLS_TAXONOMY) {
    byId.set(s.id, s.name);
    map.set(s.id.toLowerCase(), s.name);
    map.set(s.name.toLowerCase(), s.name);
    for (const a of s.aliases) map.set(a.toLowerCase(), s.name);
  }
  for (const { skillId, synonym } of synonyms) {
    const canonical = byId.get(skillId) ?? skillId;
    map.set(synonym.toLowerCase().trim(), canonical);
  }
  return (term: string) => {
    const t = term.trim();
    return map.get(t.toLowerCase()) ?? t;
  };
}

function uniq(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

export async function recommendBountiesForUser(
  db: Db,
  userId: string,
  opts: { limit?: number; strategy?: string | null } = {},
) {
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 50);
  const profile = await db.creatorProfile.findUnique({ where: { userId } });
  if (!profile) throw new HttpError(404, 'Create a creator profile to get recommendations');

  const [synonyms, applied, dismissed, lastCompleted] = await Promise.all([
    db.skillSynonym.findMany({ select: { skillId: true, synonym: true } }),
    db.bountyApplication.findMany({ where: { applicantId: userId }, select: { bountyId: true } }),
    db.matchFeedback.findMany({
      where: { userId, mode: FEEDBACK_MODE, helpful: false },
      select: { matchId: true },
    }),
    db.bountyApplication.findFirst({
      where: { applicantId: userId, status: 'ACCEPTED', bounty: { status: 'COMPLETED' } },
      orderBy: { updatedAt: 'desc' },
      select: { updatedAt: true },
    }),
  ]);
  const canon = buildCanonicalizer(synonyms);
  const exclude = uniq([...applied.map((a) => a.bountyId), ...dismissed.map((d) => d.matchId)]);

  const candidates = await db.bounty.findMany({
    where: {
      status: 'OPEN',
      deadline: { gt: new Date() },
      creatorId: { not: userId },
      ...(exclude.length ? { id: { notIn: exclude } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: MAX_CANDIDATES,
    select: {
      id: true,
      title: true,
      description: true,
      budget: true,
      deadline: true,
      category: true,
      tags: true,
      difficulty: true,
      createdAt: true,
      _count: { select: { applications: true } },
    },
  });

  const creator: CreatorFeatures = {
    profileId: profile.id,
    userId,
    displayName: profile.displayName,
    bio: profile.bio,
    discipline: profile.discipline,
    skills: uniq(profile.skills.map(canon)),
    rating: profile.rating,
    completedProjects: profile.completedProjects,
    lastBountyCompletedAt: lastCompleted?.updatedAt.toISOString() ?? null,
    acceptingWork: profile.acceptingWork,
    hourlyRate: profile.hourlyRate,
    projectRateMin: profile.projectRateMin,
    projectRateMax: profile.projectRateMax,
  };
  const byId = new Map(candidates.map((b) => [b.id, b]));
  const features: BountyFeatures[] = candidates.map((b) => ({
    id: b.id,
    title: b.title,
    description: b.description,
    budget: b.budget,
    category: b.category,
    tags: uniq(b.tags.map(canon)),
  }));

  const strategy = assignStrategy(userId, opts.strategy);
  const ranked = rankBountiesForCreator(features, creator, strategy, limit);
  return {
    strategy,
    candidateCount: candidates.length,
    recommendations: ranked.map(({ bounty, breakdown }) => {
      const b = byId.get(bounty.id)!;
      const matchedSkills = bounty.tags.filter((t) =>
        creator.skills.some((s) => s.toLowerCase() === t.toLowerCase()),
      );
      return {
        bounty: {
          id: b.id,
          title: b.title,
          budget: b.budget,
          deadline: b.deadline,
          category: b.category,
          tags: b.tags,
          difficulty: b.difficulty,
          applicationCount: b._count.applications,
          createdAt: b.createdAt,
        },
        score: breakdown.score,
        reasons: breakdown.reasons,
        matchedSkills,
        components: breakdown.components,
      };
    }),
  };
}

/** Record whether a recommendation was useful; "not helpful" hides it. */
export async function recordRecommendationFeedback(
  db: Db,
  userId: string,
  input: z.infer<typeof recommendationFeedbackSchema>,
) {
  const bounty = await db.bounty.findUnique({ where: { id: input.bountyId }, select: { id: true } });
  if (!bounty) throw new HttpError(404, 'Bounty not found');
  return db.matchFeedback.create({
    data: {
      userId,
      strategy: assignStrategy(userId),
      mode: FEEDBACK_MODE,
      contextId: userId,
      matchId: input.bountyId,
      score: input.score ?? null,
      helpful: input.helpful,
    },
    select: { id: true, matchId: true, helpful: true, createdAt: true },
  });
}

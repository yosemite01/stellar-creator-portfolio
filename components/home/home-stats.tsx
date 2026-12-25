'use client';

import { trpc } from '@/lib/trpc-client';
import { AnimatedCounter } from '@/components/marketing/animated-counter';

/** Landing-page headline counts (client island: live tRPC query). */
export function HomeStats() {
  const statsQuery = trpc.creators.stats.useQuery();
  const creatorCount = statsQuery.data?.creatorCount ?? 0;
  const projectCount = statsQuery.data?.projectCount ?? 0;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
      <AnimatedCounter value={creatorCount} label="Tamgora Creators" suffix="+" />
      <AnimatedCounter value={projectCount} label="Incredible Projects" suffix="+" />
      <AnimatedCounter value={15} label="Non-Tech Disciplines" suffix="+" />
    </div>
  );
}

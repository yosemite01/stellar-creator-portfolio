'use client';

import dynamic from 'next/dynamic';
import { trpc } from '@/lib/trpc-client';
import { CardSkeleton, CardSkeletonGrid } from '@/components/skeletons/card-skeleton';

// Creator cards (tooltips, reputation badges) are only fetched once there are
// creators to show, not with the landing page itself.
const CreatorCard = dynamic(
  () => import('@/components/cards/creator-card').then((m) => m.CreatorCard),
  { loading: () => <CardSkeleton /> },
);

/** Featured creators grid (client island: live tRPC query). */
export function HomeFeaturedCreators() {
  const featuredQuery = trpc.creators.featured.useQuery({ limit: 3 });

  if (featuredQuery.isLoading) return <CardSkeletonGrid count={3} />;

  if (featuredQuery.isError) {
    return (
      <div className="text-center py-12 mb-12">
        <p className="text-muted-foreground">Unable to load creators right now. Please try again later.</p>
      </div>
    );
  }

  const creators = featuredQuery.data ?? [];
  if (creators.length === 0) {
    return (
      <div className="text-center py-12 mb-12">
        <p className="text-muted-foreground">No creators yet. Be the first to join the marketplace.</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
      {creators.map((creator) => (
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- unchanged from the previous page: the tRPC card shape is a subset of Creator
        <CreatorCard key={creator.id} creator={creator as any} />
      ))}
    </div>
  );
}

import { MyBounties } from '@/components/bounties/my-bounties';

export const metadata = {
  title: 'My bounties',
  description: 'Review applications on the bounties you posted and hire into escrow.',
};

export default function MyBountiesPage() {
  return (
    <div className="container max-w-4xl mx-auto px-4 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">My bounties</h1>
          <p className="text-muted-foreground mt-1">
            Compare applicants by reputation, budget and timeline, then hire straight into escrow.
          </p>
        </div>
        <MyBounties />
    </div>
  );
}

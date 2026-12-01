import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { MyBounties } from '@/components/bounties/my-bounties';

export const metadata = {
  title: 'My bounties',
  description: 'Review applications on the bounties you posted and hire into escrow.',
};

export default function MyBountiesPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />
      <main id="main-content" tabIndex={-1} className="flex-grow container max-w-4xl mx-auto px-4 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">My bounties</h1>
          <p className="text-muted-foreground mt-1">
            Compare applicants by reputation, budget and timeline, then hire straight into escrow.
          </p>
        </div>
        <MyBounties />
      </main>
      <Footer />
    </div>
  );
}

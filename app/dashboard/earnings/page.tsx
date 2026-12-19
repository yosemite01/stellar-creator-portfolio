import { Suspense } from 'react';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { EarningsDashboard } from '@/components/analytics/earnings-dashboard';
import { EarningsSkeleton } from '@/components/ui/skeleton-group';
import { getServerSession } from '@/lib/auth/auth';
import { getEarningTransactions } from '@/lib/earnings-data';
import { prisma } from '@/lib/prisma';

export const metadata = {
  title: 'Earnings | Tamgora',
  description: 'Track your freelance earnings and export tax documents.',
};

function parseDateParam(value: string | string[] | undefined): Date | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

async function EarningsSection({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession();
  const params = searchParams ? await searchParams : {};
  const startDate = parseDateParam(params.startDate);
  const endDate = parseDateParam(params.endDate);

  const transactions = session?.user?.id
    ? await getEarningTransactions(session.user.id, prisma)
    : [];

  const filteredTransactions = transactions.filter((transaction) => {
    const date = new Date(transaction.createdAt);
    if (Number.isNaN(date.getTime())) return false;
    if (startDate && date < startDate) return false;
    if (endDate) {
      const endOfDay = new Date(endDate);
      endOfDay.setHours(23, 59, 59, 999);
      if (date > endOfDay) return false;
    }
    return true;
  });

  return (
    <EarningsDashboard
      transactions={filteredTransactions}
      startDate={params.startDate as string | undefined}
      endDate={params.endDate as string | undefined}
    />
  );
}

export default function EarningsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />
      <main id="main-content" tabIndex={-1} className="flex-grow container max-w-5xl mx-auto px-4 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">Earnings</h1>
          <p className="text-muted-foreground mt-1">
            Track your income, filter by date range, and export tax documents.
          </p>
        </div>
        <Suspense fallback={<EarningsSkeleton />}>
          <EarningsSection searchParams={searchParams} />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}

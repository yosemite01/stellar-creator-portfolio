import { Suspense } from 'react';
import { EarningsDashboard } from '@/components/analytics/earnings-dashboard';
import { EarningsSkeleton } from '@/components/ui/skeleton-group';
import { getServerSession } from '@/lib/auth/auth';
import { getEarningTransactions } from '@/lib/earnings-data';
import { prisma } from '@/lib/prisma';

export const metadata = {
  title: 'Earnings | Tamgora',
  description: 'Track your freelance earnings and export tax documents.',
};

/** Accept only YYYY-MM-DD so the value can seed a native date input. */
function parseDateParam(value: string | string[] | undefined): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  return Number.isNaN(new Date(value).getTime()) ? undefined : value;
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

  return (
    <EarningsDashboard
      transactions={transactions}
      startDate={startDate}
      endDate={endDate}
    />
  );
}

export default function EarningsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="container max-w-5xl mx-auto px-4 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">Earnings</h1>
          <p className="text-muted-foreground mt-1">
            Track your income, filter by date range, and export tax documents.
          </p>
        </div>
        <Suspense fallback={<EarningsSkeleton />}>
          <EarningsSection searchParams={searchParams} />
        </Suspense>
    </div>
  );
}

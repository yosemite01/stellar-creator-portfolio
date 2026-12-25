import { EscrowDashboard } from '@/components/escrow/escrow-dashboard';

export const metadata = {
  title: 'Escrows | Tamgora',
  description: 'Track escrow milestones, release payments and raise disputes.',
};

export default function EscrowsPage() {
  return (
    <div className="container max-w-4xl mx-auto px-4 py-10">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">Escrows</h1>
        <p className="text-muted-foreground mt-1">
          Every milestone you&apos;re paying for or getting paid for. Submit work, release funds, or raise a dispute.
        </p>
      </div>
      <EscrowDashboard />
    </div>
  );
}

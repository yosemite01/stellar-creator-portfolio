import type { Metadata } from 'next';
import { ErrorBoundary } from '@/components/errors/error-boundary';
import { DashboardNav } from '@/components/dashboard/dashboard-nav';
import { Footer } from '@/components/layout/footer';
import { Header } from '@/components/layout/header';

export const metadata: Metadata = {
  title: 'Dashboard',
  description: 'Manage your projects, bounties, and earnings on Tamgora.',
};

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />
      <DashboardNav />
      <main id="main-content" tabIndex={-1} className="flex-grow">
        <ErrorBoundary>{children}</ErrorBoundary>
      </main>
      <Footer />
    </div>
  );
}

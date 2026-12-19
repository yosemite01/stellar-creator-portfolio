import { Suspense } from 'react';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { IpfsStorageBrowser } from '@/components/ipfs/ipfs-storage-browser';
import { FileBrowserSkeleton } from '@/components/ui/skeleton-group';
import { getServerSession } from '@/lib/auth/auth';
import { prisma } from '@/lib/prisma';

export const metadata = {
  title: 'Decentralized Files | Tamgora',
  description: 'Browse and pin files to IPFS decentralized storage',
};

const STORAGE_QUOTA_BYTES = 100 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function PinnedFilesContent() {
  const session = await getServerSession();
  const pinnedRows = session?.user?.id
    ? await prisma.pinnedFile.findMany({
        where: { ownerId: session.user.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      })
    : [];

  const initialFiles = pinnedRows.map((row) => ({
    cid: row.cid,
    name: `pinned-${row.cid.slice(0, 10)}`,
    size: row.size,
    type: 'application/octet-stream',
    pinned: true,
    uploadedAt: row.createdAt.toISOString(),
  }));

  const usedBytes = pinnedRows.reduce((total, row) => total + row.size, 0);
  const usedPercent = Math.min(100, Math.round((usedBytes / STORAGE_QUOTA_BYTES) * 100));

  return (
    <div className="space-y-6">
      <section
        aria-label="Storage quota"
        className="rounded-lg border border-border bg-card p-4"
      >
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium">Storage used</span>
          <span className="text-muted-foreground">
            {formatBytes(usedBytes)} of {formatBytes(STORAGE_QUOTA_BYTES)} ({usedPercent}%)
          </span>
        </div>
        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={usedPercent}
          aria-label="Storage quota usage"
        >
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${usedPercent}%` }}
          />
        </div>
      </section>
      <IpfsStorageBrowser initialFiles={initialFiles.length > 0 ? initialFiles : undefined} />
    </div>
  );
}

export default function DashboardFilesPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />
      <main id="main-content" tabIndex={-1} className="flex-grow py-12 px-4">
        <Suspense fallback={<FileBrowserSkeleton />}>
          <PinnedFilesContent />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}

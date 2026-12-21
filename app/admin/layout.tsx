import type { Metadata } from 'next';
import { AdminSidebar } from '@/components/layout/admin-sidebar';
import { SidebarLayout } from '@/components/layout/sidebar';
import { I18nProvider } from '@/components/providers/i18n-provider';

export const metadata: Metadata = {
  title: 'Admin',
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nProvider>
      <SidebarLayout sidebar={<AdminSidebar />}>{children}</SidebarLayout>
    </I18nProvider>
  );
}

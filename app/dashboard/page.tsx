import { redirect } from 'next/navigation';

/** `/dashboard` is linked from the nav and is the post-login default; land on the first section. */
export default function DashboardIndexPage() {
  redirect('/dashboard/bounties');
}

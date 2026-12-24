import { redirect } from 'next/navigation';

/**
 * `/admin` is linked from admin pages ("back to Admin"). Land on Reports, the
 * one section every admin role (SUPPORT and up) can open; the sidebar lists the rest.
 */
export default function AdminIndexPage() {
  redirect('/admin/reports');
}

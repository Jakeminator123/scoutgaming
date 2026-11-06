import type { ReactNode } from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { adminPagePath, adminSession } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Admin · Scoutgaming', referrer: 'no-referrer', robots: { index: false, follow: false } } as const;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { session } = await adminSession();
  return <AdminShell user={String(session.user)} path={await adminPagePath()}>{children}</AdminShell>;
}

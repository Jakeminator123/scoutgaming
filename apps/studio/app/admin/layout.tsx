import type { ReactNode } from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { headers } from 'next/headers';
import { adminPagePath, adminSession } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Admin · Scoutgaming', referrer: 'no-referrer', robots: { index: false, follow: false } } as const;

// Inloggningen (/admin/login) och lösenordsbytet (/admin/set-password) ligger i samma mapp men är inte Admins sidor:
// proxy.ts sätter x-admin-page bara på dem som är det, och utan den ritas barnet som det är, utan skal och utan session.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  if (!(await headers()).get('x-admin-page')) return children;
  const { session } = await adminSession();
  return <AdminShell user={String(session.user)} path={await adminPagePath()}>{children}</AdminShell>;
}

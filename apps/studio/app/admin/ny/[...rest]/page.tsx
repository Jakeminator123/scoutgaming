import { Btn, Page } from '@/components/portal/ui';
import { adminSession } from '@/lib/admin-pages';
import { oldAdminHref } from '@/components/admin/admin-menu.mjs';

export const dynamic = 'force-dynamic';

// Adresser utan egen sida ännu: vägen vidare går till samma adress i gamla Admin.
export default async function AdminPendingPage({ params }: { params: Promise<{ rest: string[] }> }) {
  await adminSession();
  const path = (await params).rest.map(encodeURIComponent).join('/');
  return <Page title="Sidan finns inte här än" intro="Den här delen av Admin är inte flyttad ännu." actions={<Btn href={oldAdminHref(path)} tone="primary">Öppna i gamla Admin</Btn>} />;
}

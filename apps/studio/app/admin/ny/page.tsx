import { Page } from '@/components/portal/ui';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminOverviewPage() {
  const { administration } = await readAdminCatalog();
  return <Page title="Översikt" intro={`${administration.operators.length} bolag, ${administration.rooms.length} spelbord och ${administration.dealers.length} dealers.`} />;
}

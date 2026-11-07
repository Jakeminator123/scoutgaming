import { notFound, redirect } from 'next/navigation';
import { DealerOverviewLoader } from '@/components/admin/dealer-tool-loader';
import { movedDealerPage } from '@/components/admin/old-links.mjs';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

// Klipp: dealerns klipp som spelets gång, med facket till höger. En gammal adress med klippkartans val (flik,
// panel, tool) leder till dealerns sida som tagit över valet.
export default async function AdminDealerClipsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const dealer = (await readAdminCatalog()).administration.dealers.find(row => row.id === decodeURIComponent(id) && !row.archived);
  if (!dealer) notFound();
  const moved = movedDealerPage(dealer.id, query);
  if (moved) redirect(moved);
  return <DealerOverviewLoader dealerId={dealer.id} name={dealer.name} />;
}

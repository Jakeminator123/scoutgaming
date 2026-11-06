import { notFound } from 'next/navigation';
import { DealerClipLoader } from '@/components/admin/dealer-tool-loader';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

// Ändra klipp: klippkartan hel, på sin egen adress under dealern. Sidan Klipp är översikten.
export default async function AdminDealerMapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const dealer = (await readAdminCatalog()).administration.dealers.find(row => row.id === decodeURIComponent(id) && !row.archived);
  if (!dealer) notFound();
  return <DealerClipLoader dealerId={dealer.id} name={dealer.name} map />;
}

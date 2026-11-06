import { notFound } from 'next/navigation';
import { DealerVoiceLoader } from '@/components/admin/dealer-tool-loader';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminDealerVoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const dealer = (await readAdminCatalog()).administration.dealers.find(row => row.id === decodeURIComponent(id) && !row.archived);
  if (!dealer) notFound();
  return <DealerVoiceLoader dealerId={dealer.id} name={dealer.name} />;
}

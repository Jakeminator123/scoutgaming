import { redirect } from 'next/navigation';
import { dealerHref } from '@/components/admin/dealer-page.mjs';

export const dynamic = 'force-dynamic';

// Den gamla klippkartans adress. Klippen byts, bedöms och laddas upp på dealerns sida Klipp; ett bokmärke landar där.
export default async function AdminDealerMapPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(dealerHref(decodeURIComponent((await params).id)));
}

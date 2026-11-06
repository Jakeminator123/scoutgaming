import { notFound, redirect } from 'next/navigation';
import { dealerMapHref } from '@/components/admin/dealer-clips.mjs';
import { DealerOverviewLoader } from '@/components/admin/dealer-tool-loader';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

const MAP_KEYS = ['flik', 'panel', 'tool'];
function mapQuery(query: Record<string, string | string[] | undefined>) {
  if (!MAP_KEYS.some(key => query[key])) return '';
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) next.append(key, item);
  return next.toString();
}

// Klipp: dealerns klipp som spelets gång. En adress som bär klippkartans egna val (flik, panel, tool) hör till
// klippkartan och skickas dit, så att äldre länkar fortsätter att fungera.
export default async function AdminDealerClipsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const dealer = (await readAdminCatalog()).administration.dealers.find(row => row.id === decodeURIComponent(id) && !row.archived);
  if (!dealer) notFound();
  const map = mapQuery(query);
  if (map) redirect(`${dealerMapHref(dealer.id)}?${map}`);
  return <DealerOverviewLoader dealerId={dealer.id} name={dealer.name} />;
}

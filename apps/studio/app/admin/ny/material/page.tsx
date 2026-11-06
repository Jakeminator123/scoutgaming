import { CardGrid, ListCard, MaterialThumb } from '@/components/admin/admin-cards';
import { materialFilter, materialFilterHref, materialFilters, materialRows, materialUploadHref } from '@/components/admin/material-list.mjs';
import { Badge, Btn, Empty, Note, Page } from '@/components/portal/ui';
import { readAdminDealerStudios, readAdminSaved } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminMaterialPage({ searchParams }: { searchParams: Promise<{ filter?: string | string[] }> }) {
  const filter = materialFilter((await searchParams).filter);
  const [{ project }, { states, failed }] = await Promise.all([readAdminSaved(), readAdminDealerStudios()]);
  const rows = materialRows({ filter, states, assets: project.layerAssets ?? [] });
  return <Page title="Material" intro="Bakgrunder, bord och stolar." actions={<Btn href={materialUploadHref(filter)} tone="primary">Ladda upp</Btn>}>
    <nav className="actions admin-filters" aria-label="Filtrera material">{materialFilters.map(row => <Btn key={row.id} href={materialFilterHref(row)} small
      tone={row.id === filter.id ? 'ink' : 'default'} aria-current={row.id === filter.id ? 'page' : undefined}>{row.label}</Btn>)}</nav>
    {failed.length ? <Note tone="warn" role="status">Uppmätt material saknas för {failed.map(dealer => dealer.label).join(', ')}. Det kunde inte läsas.</Note> : null}
    {rows.length ? <CardGrid label={filter.label}>{rows.map(row => <ListCard key={row.key} title={row.name} lines={[row.dealer ? `Dealer: ${row.dealer}` : null]}
      thumb={<MaterialThumb image={row.image} />} badge={<Badge tone={row.measured ? 'ok' : ''}>{row.measured ? 'Uppmätt' : 'Ej uppmätt'}</Badge>} />)}</CardGrid>
      : <Empty title={filter.none} text="Ladda upp det första." />}
  </Page>;
}

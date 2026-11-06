import { CardGrid, ListCard, MaterialThumb } from '@/components/admin/admin-cards';
import { materialFilter, materialFilterHref, materialFilters, materialRows, materialUploadHref, motionText } from '@/components/admin/material-list.mjs';
import { Badge, Btn, Empty, Note, Page, TechnicalDetails } from '@/components/portal/ui';
import { readAdminDealerStudios, readAdminSaved } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

type MaterialRow = { key: string; name: string; dealer: string | null; measured: boolean; image: string | null; motion: number };

const MaterialCards = ({ rows, label }: { rows: MaterialRow[]; label: string }) => <CardGrid label={label}>{rows.map(row =>
  <ListCard key={row.key} title={row.name} lines={[row.dealer ? `Dealer: ${row.dealer}` : null, motionText(row.motion)]}
    thumb={<MaterialThumb image={row.image} />} badge={<Badge tone={row.measured ? 'ok' : ''}>{row.measured ? 'Uppmätt' : 'Ej uppmätt'}</Badge>} />)}</CardGrid>;

export default async function AdminMaterialPage({ searchParams }: { searchParams: Promise<{ filter?: string | string[] }> }) {
  const filter = materialFilter((await searchParams).filter);
  const [{ project }, { states, failed }] = await Promise.all([readAdminSaved(), readAdminDealerStudios()]);
  const { rows, loose } = materialRows({ filter, states, assets: project.layerAssets ?? [], lanes: project.lanes ?? [] });
  return <Page title="Material" intro="Bakgrunder, bord och stolar. Rörelseklipp räknas på sin bakgrund." actions={<Btn href={materialUploadHref(filter)} tone="primary">Ladda upp</Btn>}>
    <nav className="actions admin-filters" aria-label="Filtrera material">{materialFilters.map(row => <Btn key={row.id} href={materialFilterHref(row)} small
      tone={row.id === filter.id ? 'ink' : 'default'} aria-current={row.id === filter.id ? 'page' : undefined}>{row.label}</Btn>)}</nav>
    {failed.length ? <Note tone="warn" role="status">Uppmätt material saknas för {failed.map(dealer => dealer.label).join(', ')}. Det kunde inte läsas.</Note> : null}
    {rows.length ? <MaterialCards rows={rows} label={filter.label} /> : <Empty title={filter.none} text="Ladda upp det första." />}
    {loose.length ? <TechnicalDetails title={`Filmer utan scen (${loose.length})`}><MaterialCards rows={loose} label="Filmer utan scen" /></TechnicalDetails> : null}
  </Page>;
}

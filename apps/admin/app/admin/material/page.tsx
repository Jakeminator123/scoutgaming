import { redirect } from 'next/navigation';
import { CardGrid, ListCard, MaterialThumb, type CardVersion } from '@/components/admin/admin-cards';
import { CHAIR_NOTE, materialFilter, movedPage, materialFilterHref, materialFilters, materialRows, materialUploadRole, motionText } from '@/components/admin/material-list.mjs';
import { MaterialRemove, MaterialUpload } from '@/components/admin/material-tools';
import { Badge, Btn, Empty, Note, Page, TechnicalDetails, type Tone } from '@/components/portal/ui';
import { MaterialReplace } from '@/components/admin/material-replace-tool';
import { readAdminDealerStudios, readAdminSaved } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

type MaterialRow = { key: string; name: string; dealer: string | null; measured: boolean; version: string; standard: { label: string; tone: string } | null; image: string | null; motion: number; role?: string; remove?: { id: string; pathname: string; sha256: string; size: number } };

const MaterialCards = ({ rows, label, revision }: { rows: MaterialRow[]; label: string; revision: string }) => <CardGrid label={label}>{rows.map(row =>
  <ListCard key={row.key} title={row.name} lines={[row.dealer ? `Dealer: ${row.dealer}` : null, motionText(row.motion)]}
    thumb={<MaterialThumb image={row.image} />} version={row.version as CardVersion} badge={row.standard ? <Badge tone={row.standard.tone as Tone}>{row.standard.label}</Badge> : undefined}
    foot={row.remove ? <>{row.role === 'background' || row.role === 'table' ? <MaterialReplace id={row.remove.id} name={row.name} role={row.role} /> : null}
      <MaterialRemove name={row.name} target={{ ...row.remove, expectedRevision: revision }} /></> : null} />)}</CardGrid>;

export default async function AdminMaterialPage({ searchParams }: { searchParams: Promise<{ filter?: string | string[] }> }) {
  const moved = movedPage('material', await searchParams);
  if (moved) redirect(moved);
  const filter = materialFilter((await searchParams).filter);
  const [{ project, projectRevision }, { states, failed }] = await Promise.all([readAdminSaved(), readAdminDealerStudios()]);
  const uploadRole = materialUploadRole(filter);
  const { rows, loose } = materialRows({ filter, states, assets: project.layerAssets ?? [], lanes: project.lanes ?? [] });
  return <Page title="Material" intro="Material är filerna en scen byggs av: bakgrunder, bord och detaljer. Ladda upp en bakgrund här och välj den sedan på scenen. Rörelseklipp räknas på sin bakgrund." >
    <nav className="actions admin-filters" aria-label="Filtrera material">{materialFilters.map(row => <Btn key={row.id} href={materialFilterHref(row)} small
      tone={row.id === filter.id ? 'ink' : 'default'} aria-current={row.id === filter.id ? 'page' : undefined}>{row.label}</Btn>)}</nav>
    {uploadRole ? <MaterialUpload key={uploadRole} role={uploadRole} /> : <p className="small muted">{CHAIR_NOTE}</p>}
    {failed.length ? <Note tone="warn" role="status">Uppmätt material saknas för {failed.map(dealer => dealer.label).join(', ')}. Det kunde inte läsas.</Note> : null}
    {rows.length ? <MaterialCards rows={rows} label={filter.label} revision={projectRevision} /> : <Empty title={filter.none} text={filter.first} />}
    {loose.length ? <TechnicalDetails title={`Filmer utan scen (${loose.length})`}><MaterialCards rows={loose} label="Filmer utan scen" revision={projectRevision} /></TechnicalDetails> : null}
  </Page>;
}

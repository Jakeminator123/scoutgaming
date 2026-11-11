import { redirect } from 'next/navigation';
import { CHAIR_NOTE, filterCounts, galleryFilter, galleryFilterHref, galleryModel, galleryView, GALLERY_FILTERS } from '@/components/admin/material-gallery.mjs';
import { movedPage } from '@/components/admin/old-links.mjs';
import { MaterialGallery } from '@/components/admin/material-gallery-view';
import { StandardBox, StandardCards } from '@/components/admin/material-standards';
import { MaterialUpload } from '@/components/admin/material-tools';
import { PendingDeletionList } from '@/components/admin/pending-deletions';
import { sceneUseChoices } from '@/components/admin/material-scene-use.mjs';
import { tableManifests } from '@/components/admin/scene-list.mjs';
import { Btn, Empty, Note, Page } from '@/components/portal/ui';
import { readAdminCatalog, readAdminDealerStudios, readAdminSaved } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

// Material (Jakob 7 november 2026): ett galleri över allt material i biblioteket, med standarden överst, versionerna av
// samma sak bredvid varandra och Ta bort på varje kort och för flera på en gång. Modellen står i material-gallery.mjs.
export default async function AdminMaterialPage({ searchParams }: { searchParams: Promise<{ filter?: string | string[] }> }) {
  const query = await searchParams, moved = movedPage('material', query);
  if (moved) redirect(moved);
  const filter = galleryFilter(query.filter);
  const [{ project, projectRevision }, { states, failed, orphans }, { administration }] = await Promise.all([readAdminSaved(), readAdminDealerStudios(), readAdminCatalog()]);
  const model = galleryModel({ project, states, rooms: administration.rooms, operators: administration.operators, administration, orphans });
  const sections = galleryView(model, filter), counts = filterCounts(model);
  const empty = sections.every(section => !section.groups.length && !section.singles.length);
  // Använd i scen: scenerna och borden som är uppmätta för deras dealers, ur alla dealers bordsmanifest. Bara när galleriet visas.
  const scenes = filter.id === 'standarder' || empty ? null : sceneUseChoices({ project, manifests: tableManifests(states), administration });
  // Borttaget material vars fil ännu väntar på referensgrinden (lib/layer-asset-deletion.mjs): det syns här med orsaken.
  const pending = ((project as unknown as { layerAssetDeletions?: { asset: { id: string; label: string }; state: string; requestedAt: string }[] }).layerAssetDeletions ?? [])
    .filter(row => row.state === 'pending').map(row => ({ id: row.asset.id, name: row.asset.label, requestedAt: row.requestedAt }));
  return <Page title="Material" intro="Allt en scen byggs av: bakgrunder, bord, detaljer och dealernas lobbymedia. Varje kort säger vad filen är och var den används. Samma sak i flera versioner står samlad. Används inte samlar det som kan tas bort: lösa rörelseklipp, lobbymedia utan dealer, arkiverat, det som bara sparade scener i Arkivet pekar på, dealernas sparade material och det som är sparat för dealers som inte finns.">
    <StandardBox standard={model.standard} deviations={model.deviations} />
    <nav className="actions admin-filters" aria-label="Filtrera material">{GALLERY_FILTERS.map(row => <Btn key={row.id} href={galleryFilterHref(row)} small
      tone={row.id === filter.id ? 'ink' : 'default'} aria-current={row.id === filter.id ? 'page' : undefined}>{row.label}{counts[row.id] ? ` ${counts[row.id]}` : ''}</Btn>)}</nav>
    {filter.upload ? <MaterialUpload key={filter.upload} role={filter.upload as 'background' | 'table'} /> : null}
    {filter.id === 'stol' ? <p className="small muted">{CHAIR_NOTE}</p> : null}
    <PendingDeletionList entries={pending} />
    {failed.length ? <Note tone="warn" role="status">Dealernas sparade material saknas för {failed.map(dealer => dealer.label).join(', ')}. Det kunde inte läsas.</Note> : null}
    {filter.id === 'standarder' ? <StandardCards standard={model.standard} banks={model.banks.banks} own={model.banks.own} />
      : empty ? <Empty title={filter.none} text={filter.first} /> : <MaterialGallery sections={sections} revision={projectRevision} unused={filter.id === 'oanvant'} scenes={scenes} />}
  </Page>;
}

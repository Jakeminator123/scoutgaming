import { CardGrid, ListCard, SceneCover, type CardVersion, type SceneCoverData } from '@/components/admin/admin-cards';
import { NewSceneButton } from '@/components/admin/new-scene-button';
import { SceneArchiveRemove } from '@/components/admin/scene-archive-remove';
import { SceneArchiveClear } from '@/components/admin/scene-archive-clear';
import { ResetScenesButton } from '@/components/admin/scene-reset-all';
import { resettableScenes, sceneDealers, sceneRows } from '@/components/admin/scene-list.mjs';
import { Badge, Empty, Note, Page, TechnicalDetails, type Tone } from '@/components/portal/ui';
import { readAdminCatalog, readAdminDealerStudios, readAdminSaved, readAdminVideos } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

type SceneRow = { key: string; name: string; href: string; lines: (string | null)[]; cover: SceneCoverData; badge: { label: string; tone: string }; version: string; remove?: { dealerId: string; versionId: string } };

const SceneCards = ({ rows, label }: { rows: SceneRow[]; label: string }) => <CardGrid label={label}>{rows.map(row =>
  <ListCard key={row.key} href={row.href} title={row.name} lines={row.lines} version={row.version as CardVersion} thumb={<SceneCover cover={row.cover} />} badge={<Badge tone={row.badge.tone as Tone}>{row.badge.label}</Badge>}
    foot={row.remove ? <SceneArchiveRemove {...row.remove} name={row.name} /> : null} />)}</CardGrid>;

export default async function AdminScenesPage() {
  // Klippen ger bilderna dealerns vila; utan dem visar korten bakgrund och bord som förut.
  const [{ administration }, { project }, { states, failed }, inventory] = await Promise.all([readAdminCatalog(), readAdminSaved(), readAdminDealerStudios(), readAdminVideos().catch(() => null)]);
  const { used, unused, archive } = sceneRows({ states, project, rooms: administration.rooms, inventory });
  const resettable = resettableScenes([...used, ...unused]);
  return <Page title="Scener" intro="En scen är en dealer med en bakgrund och ett bord. Ett spelbord visar en scen. Öppna en scen för att byta bakgrund eller bord."
    actions={<NewSceneButton dealers={sceneDealers(administration.dealers)} />}>
    <p className="small muted">Spara utkast på en scen ändrar inte spelet. Spelbordet visar ändringen när det publicerats på bolagets sida och nästa runda börjar.</p>
    <TechnicalDetails title="Vad märkena betyder"><p className="small muted">Följer standarden betyder standardbordet (bord A) på sin uppmätta plats
 och bakgrund i minst 1920 × 1080. Följer standardens mått betyder ett annat bord med bord A:s mått och plats, bara utseendet skiljer. Spelaren kan välja bakgrund och bord bland bolagets scener som följer standarden. V2 är en scen gjord här, V3 en sparad version från dealerns sida.</p></TechnicalDetails>
    {resettable.length ? <ResetScenesButton scenes={resettable} /> : null}
    {failed.length ? <Note tone="warn" role="status">{failed.map(dealer => dealer.label).join(', ')} kunde inte läsas. Arkivet kan sakna scener, och en scen kan stå som Avviker fast den följer standarden.</Note> : null}
    {used.length ? <SceneCards rows={used} label="Scener vid spelbord" /> : <Empty title="Inget spelbord använder en scen än" text="Tryck Ny scen och välj dealer, bolag och bakgrund." />}
    {unused.length ? <TechnicalDetails title={`Utan spelbord (${unused.length})`}><SceneCards rows={unused} label="Scener utan spelbord" /></TechnicalDetails> : null}
    {archive.length ? <TechnicalDetails title={`Arkiv (${archive.length})`}><p className="small muted">Arkivet är dealernas sparade scener. Inget spelbord visar dem. Ta bort en i taget eller allt på en gång.</p>
      <div className="actions"><SceneArchiveClear /></div><SceneCards rows={archive} label="Arkiv" /></TechnicalDetails> : null}
  </Page>;
}

import { CardGrid, ListCard, SceneCover, type SceneCoverData } from '@/components/admin/admin-cards';
import { oldAdminHref } from '@/components/admin/admin-menu.mjs';
import { SceneArchiveRemove } from '@/components/admin/scene-archive-remove';
import { sceneRows } from '@/components/admin/scene-list.mjs';
import { Badge, Btn, Empty, Note, Page, TechnicalDetails, type Tone } from '@/components/portal/ui';
import { readAdminCatalog, readAdminDealerStudios, readAdminSaved } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

type SceneRow = { key: string; name: string; href: string; lines: (string | null)[]; cover: SceneCoverData; badge: { label: string; tone: string }; remove?: { dealerId: string; versionId: string } };

const SceneCards = ({ rows, label }: { rows: SceneRow[]; label: string }) => <CardGrid label={label}>{rows.map(row =>
  <ListCard key={row.key} href={row.href} title={row.name} lines={row.lines} thumb={<SceneCover cover={row.cover} />} badge={<Badge tone={row.badge.tone as Tone}>{row.badge.label}</Badge>}
    foot={row.remove ? <SceneArchiveRemove {...row.remove} name={row.name} /> : null} />)}</CardGrid>;

export default async function AdminScenesPage() {
  const [{ administration }, { project }, { states, failed }] = await Promise.all([readAdminCatalog(), readAdminSaved(), readAdminDealerStudios()]);
  const { used, unused, archive } = sceneRows({ states, project, rooms: administration.rooms });
  return <Page title="Scener" intro="En scen är en dealer med en bakgrund och ett bord. Ett spelbord visar en scen. Öppna en scen för att byta bakgrund eller bord."
    actions={<Btn href={oldAdminHref('/scenes')} tone="primary">Ny scen</Btn>}>
    <p className="small muted">Standard 4 betyder djupt brett bord på sin uppmätta plats och bakgrund i 1920 × 1080. Blandad betyder att något avviker.</p>
    {failed.length ? <Note tone="warn" role="status">{failed.map(dealer => dealer.label).join(', ')} kunde inte läsas. Arkivet kan sakna scener, och en scen kan stå som Blandad fast den följer Standard 4.</Note> : null}
    {used.length ? <SceneCards rows={used} label="Scener vid spelbord" /> : <Empty title="Inget spelbord använder en scen än" text="Skapa en scen med Ny scen och välj den på ett spelbord." />}
    {unused.length ? <TechnicalDetails title={`Utan spelbord (${unused.length})`}><SceneCards rows={unused} label="Scener utan spelbord" /></TechnicalDetails> : null}
    {archive.length ? <TechnicalDetails title={`Arkiv (${archive.length})`}><SceneCards rows={archive} label="Arkiv" /></TechnicalDetails> : null}
  </Page>;
}

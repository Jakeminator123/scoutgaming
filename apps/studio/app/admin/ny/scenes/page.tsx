import { CardGrid, ListCard, SceneCover } from '@/components/admin/admin-cards';
import { oldAdminHref } from '@/components/admin/admin-menu.mjs';
import { sceneRows } from '@/components/admin/scene-list.mjs';
import { Badge, Btn, Empty, Note, Page, type Tone } from '@/components/portal/ui';
import { readAdminCatalog, readAdminDealerStudios, readAdminSaved } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminScenesPage() {
  const [{ administration }, { project }, { states, failed }] = await Promise.all([readAdminCatalog(), readAdminSaved(), readAdminDealerStudios()]);
  const rows = sceneRows({ states, lanes: project.lanes ?? [], assets: project.layerAssets ?? [], rooms: administration.rooms });
  return <Page title="Scener" intro="Alla scener i en lista. Uppmätta scener kan inte väljas till spelbord än."
    actions={<Btn href={oldAdminHref('/scenes')} tone="primary">Ny scen</Btn>}>
    {failed.length ? <Note tone="warn" role="status">Uppmätta scener saknas för {failed.map(dealer => dealer.label).join(', ')}. De kunde inte läsas.</Note> : null}
    {rows.length ? <CardGrid label="Scener">{rows.map(row => <ListCard key={row.key} href={row.href} title={row.name} lines={[row.dealer ? `Dealer: ${row.dealer}` : null, row.tables]}
      thumb={<SceneCover cover={row.cover} />} badge={<Badge tone={row.badge.tone as Tone}>{row.badge.label}</Badge>} />)}</CardGrid>
      : <Empty title="Inga scener än" text="Skapa den första med Ny scen." />}
  </Page>;
}

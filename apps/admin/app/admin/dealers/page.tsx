import { dealerCoverage } from '@/components/admin/lib/dealers/dealer-coverage.mjs';
import { CardGrid, DealerThumb, ListCard } from '@/components/admin/admin-cards';
import { ClipDealerButton } from '@/components/admin/clip-dealer-button';
import { dealerRows } from '@/components/admin/dealer-list.mjs';
import { DealerTrash } from '@/components/admin/dealer-trash';
import { Badge, Btn, Empty, Note, Page, TechnicalDetails, type Tone } from '@/components/portal/ui';
import { readAdminCatalog, readAdminSaved, readAdminVideos } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

type DealerRow = { id: string; name: string; initials: string; image: string | null; loop: string | null; tables: string; clips: { label: string; tone: Tone } | null; href: string };

export default async function AdminDealersPage() {
  const [{ administration }, { project, projectRevision }, videos] = await Promise.all([readAdminCatalog(), readAdminSaved(), readAdminVideos().catch(() => null)]);
  const trash = ((project.dealerTrash ?? []) as { dealer: { id: string; label?: string } }[]).map(entry => ({ id: entry.dealer.id, name: entry.dealer.label || entry.dealer.id }));
  const rows: DealerRow[] = dealerRows({ dealers: administration.dealers, rooms: administration.rooms, project, coverageOf: videos ? (id: string) => dealerCoverage(project, videos, id) : null });
  return <Page title="Dealers" intro="En dealer är personen i bild, med sina klipp och sin röst. Öppna en dealer och tryck Sätt vid bord för att ge den ett spelbord."
    actions={<><ClipDealerButton /><Btn href="/snabb" tone="primary">Ny dealer</Btn></>}>
    {videos ? null : <Note tone="warn" role="status">Klippen kunde inte läsas. Märkena för klipp saknas just nu.</Note>}
    {rows.length ? <CardGrid label="Dealers">{rows.map(row => <ListCard key={row.id} href={row.href} title={row.name} lines={[row.tables]}
      thumb={<DealerThumb image={row.image} loop={row.loop} initials={row.initials} />} badge={row.clips ? <Badge tone={row.clips.tone}>{row.clips.label}</Badge> : null} />)}</CardGrid>
      : <Empty title="Inga dealers än" text="Skapa den första med Ny dealer: ett foto räcker." />}
    {trash.length ? <TechnicalDetails title={`Papperskorgen (${trash.length})`}><DealerTrash dealers={trash} revision={projectRevision} /></TechnicalDetails> : null}
  </Page>;
}

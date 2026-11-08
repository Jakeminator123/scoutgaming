import { notFound } from 'next/navigation';
import { dealerCoverage } from '@/components/admin/lib/dealers/dealer-coverage.mjs';
import '@/components/admin/admin-overview.css';
import { AdminTabs } from '@/components/admin/admin-tabs';
import { clipBadge } from '@/components/admin/dealer-list.mjs';
import { DEALERS_HREF, dealerHref, dealerTabs } from '@/components/admin/dealer-page.mjs';
import { DealerPublishSelf } from '@/components/admin/dealer-publish';
import { DealerRemove } from '@/components/admin/dealer-remove';
import { DealerTableButton } from '@/components/admin/dealer-table-button';
import { dealerReadiness, dealerScenes, dealerTables } from '@/components/admin/dealer-uses.mjs';
import { Badge, Btn, Card, Crumbs, Note, Page, Row, Rows, TechnicalDetails, type Tone } from '@/components/portal/ui';
import { readAdminCatalog, readAdminSaved, readAdminVideos } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminDealerUsesPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ administration }, { project, projectRevision }, videos, { id }] = await Promise.all([readAdminCatalog(), readAdminSaved(), readAdminVideos().catch(() => null), params]);
  const dealer = administration.dealers.find(row => row.id === decodeURIComponent(id) && !row.archived);
  if (!dealer) notFound();
  let coverage = null;
  try { coverage = videos ? dealerCoverage(project, videos, dealer.id) : null; } catch { /* Utan läsbar täckning visas inget märke. */ }
  const badge = clipBadge(coverage), ready = dealerReadiness(coverage), tables = dealerTables(administration, dealer.id), scenes = dealerScenes(project, dealer.id);
  const arrow = <span aria-hidden="true">→</span>;
  return <Page eyebrow={<Crumbs items={[{ label: 'Dealers', href: DEALERS_HREF }, { label: dealer.name }]} />} title={<>{dealer.name}{badge ? <Badge tone={badge.tone as Tone} dot>{badge.label}</Badge> : null}</>}
    intro="Var dealern står, och vad som krävs för spel." actions={<><DealerTableButton dealerId={dealer.id} name={dealer.name} /><DealerPublishSelf dealerId={dealer.id} dealerName={dealer.name} /></>}>
    <AdminTabs label="Dealern" items={dealerTabs(dealer.id, 'anvands')} />
    {videos ? null : <Note tone="warn" role="status">Klippen kunde inte läsas, så listan över vad som krävs saknas just nu.</Note>}
    <div className="grid c2">
      <Card title="Spelbord">{tables.length ? <Rows>{tables.map(room => <Row key={room.id} href={room.href} title={room.name} text={room.company} action={arrow}
        chip={<Badge tone={room.open ? 'ok' : 'warn'} dot>{room.open ? 'Öppet' : 'Pausat'}</Badge>} />)}</Rows>
        : <p className="small muted">Dealern står inte vid något spelbord. Tryck Sätt vid bord.</p>}</Card>
      <Card title="Scener">{scenes.length ? <Rows>{scenes.map(scene => <Row key={scene.id} href={scene.href} title={scene.name} action={arrow} />)}</Rows>
        : <p className="small muted">Ingen scen har dealern än. Sätt vid bord skapar en.</p>}</Card>
    </div>
    {ready.length ? <Card title="Krävs för spel"><Rows>{ready.map(row => <Row key={row.label} title={row.label} chip={<Badge tone={row.done ? 'ok' : 'danger'}>{row.done ? 'Klart' : 'Saknas'}</Badge>} />)}</Rows></Card> : null}
    <Card title="Klipp">
      <p className="small muted">Byt, lyssna på eller ta bort ett enskilt klipp: tryck på klippet under Klipp.</p>
      <div className="mt"><Btn small href={dealerHref(dealer.id)}>Öppna klippen</Btn></div>
    </Card>
    <Card title="Ta bort dealern">
      <p className="small muted">Kontrollen visar först vilka spelbord som påverkas. Journal och publiceringshistorik raderas aldrig.</p>
      <div className="mt"><DealerRemove dealerId={dealer.id} name={dealer.name} revision={projectRevision} /></div>
    </Card>
    <TechnicalDetails items={[['Dealer-id', dealer.id]]} />
  </Page>;
}

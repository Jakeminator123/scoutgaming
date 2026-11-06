import { gameStatus, INTERNAL_LOBBY_HREF, proofDetailsHref, proofRooms, proofStatus, shoeStatus, systemTools } from '@/components/admin/admin-system.mjs';
import { plural } from '@/components/admin/admin-overview.mjs';
import '@/components/admin/admin-overview.css';
import { Badge, Btn, Card, Empty, KV, Note, Page, Row, Rows } from '@/components/portal/ui';
import { adminSession, readAdminCatalog } from '@/lib/admin-pages';
import { readAdminApi, tryAdminRead } from '@/lib/admin-reads';

export const dynamic = 'force-dynamic';

// System: Drift. Läsande. Spelintegriteten läser hela auditkedjan, så den hämtas först när ett spelbord väljs.
export default async function AdminSystemPage({ searchParams }: { searchParams: Promise<{ spelbord?: string | string[] }> }) {
  await adminSession();
  const [overview, shoes, catalog, query] = await Promise.all([
    tryAdminRead('admin/ny overview', () => readAdminApi('overview')), tryAdminRead('admin/ny shoes', () => readAdminApi('shoes')),
    tryAdminRead('admin/ny catalog', readAdminCatalog), searchParams,
  ]);
  const game = gameStatus(overview), deck = shoeStatus(shoes);
  const rooms = catalog ? proofRooms(catalog.administration) : null;
  const chosen = rooms?.find(room => room.id === query.spelbord) ?? null;
  const proof = chosen ? proofStatus(await tryAdminRead('admin/ny shared-table-proof', () => readAdminApi(`shared-table-proof?roomId=${encodeURIComponent(chosen.id)}`)), chosen.id) : null;
  return <Page title="System" intro="Spelstatus, kortlekar och spelintegritet." actions={<Btn href={INTERNAL_LOBBY_HREF}>Intern lobby</Btn>}>
    <div className="grid c2">
      <Card title="Spelstatus">
        {!game ? <Note tone="danger" role="alert">Spelstatus kunde inte läsas.</Note> : <>
          <KV items={[['Spelare', game.players ?? '—'], ['Spelbord', game.rooms ?? '—'], ...game.events.map(row => [row.label, row.count] as [string, number])]} />
          <p className="small muted mt">{game.events.length ? 'Händelserna gäller i dag (UTC).' : 'Inga spelhändelser i dag (UTC).'}</p>
        </>}
      </Card>
      <Card title="Kortlekar">
        {!deck ? <Note tone="danger" role="alert">Kortlekarna kunde inte läsas.</Note> : <>
          <KV items={deck.items} />
          <p className="small muted mt">{[deck.partial, deck.observed ? `Läst ${deck.observed}.` : '', 'Certifieringsunderlag saknas.'].filter(Boolean).join(' ')}</p>
        </>}
      </Card>
    </div>
    <Card id="spelintegritet" title="Spelintegritet">
      {!rooms ? <Note tone="danger" role="alert">Spelborden kunde inte läsas.</Note>
        : !rooms.length ? <Empty title="Inga publicerade spelbord" text="Blackjackbord visas här när de är publicerade." />
        : <Rows className="admin-links">{rooms.map(room => <Row key={room.id} title={room.name} text={room.company} href={room.href} action={room.id === chosen?.id ? <Badge tone="ink">Vald</Badge> : <span className="small muted">Kontrollera</span>} />)}</Rows>}
      {chosen && !proof ? <Note tone="warn" className="mt" role="status">Spelintegriteten för {chosen.name} kunde inte läsas.</Note> : null}
      {chosen && proof ? <div className="mt">
        <KV items={[['Spelbord', chosen.name], ['Auditkedjan', <Badge key="chain" tone={proof.tone}>{proof.label}</Badge>], ['Kontrollerade poster', `${proof.checked} av ${proof.total}`], ['Skor', `${proof.shoes} (${plural(proof.open, 'öppen', 'öppna')}, ${plural(proof.closed, 'stängd', 'stängda')})`]]} />
        <p className="small muted mt">Ett tekniskt integritetsbevis, inte en spelcertifiering. <a href={proofDetailsHref}>Skobevisen finns i gamla Admin<span aria-hidden="true"> ↗</span></a></p>
      </div> : null}
    </Card>
    <Card title="Verktyg">
      <Rows className="admin-links">{systemTools.map(tool => <Row key={tool.id} title={tool.title} text={tool.text} href={tool.href} action={tool.old ? <span className="small muted">Gamla Admin<span aria-hidden="true"> ↗</span></span> : <span className="small muted">Öppna</span>} />)}</Rows>
    </Card>
  </Page>;
}

import { gameStatus, INTERNAL_LOBBY_HREF, movedPage, proofRooms, proofShoes, proofStatus, shoeProof, shoeStatus, systemTools } from '@/components/admin/admin-system.mjs';
import { plural } from '@/components/admin/admin-overview.mjs';
import '@/components/admin/admin-overview.css';
import { redirect } from 'next/navigation';
import { Badge, Btn, Card, Empty, KV, Note, Page, Row, Rows } from '@/components/portal/ui';
import { adminSession, readAdminCatalog } from '@/lib/admin-pages';
import { readAdminApi, tryAdminRead } from '@/lib/admin-reads';

export const dynamic = 'force-dynamic';

// System: Drift. Läsande. Spelintegriteten läser hela auditkedjan, så den hämtas först när ett spelbord väljs.
export default async function AdminSystemPage({ searchParams }: { searchParams: Promise<{ spelbord?: string | string[]; sko?: string | string[]; flik?: string | string[] }> }) {
  const moved = movedPage('system', await searchParams);
  if (moved) redirect(moved);
  await adminSession();
  const [overview, shoes, catalog, query] = await Promise.all([
    tryAdminRead('admin overview', () => readAdminApi('overview')), tryAdminRead('admin shoes', () => readAdminApi('shoes')),
    tryAdminRead('admin catalog', readAdminCatalog), searchParams,
  ]);
  const game = gameStatus(overview), deck = shoeStatus(shoes);
  const rooms = catalog ? proofRooms(catalog.administration) : null;
  const chosen = rooms?.find(room => room.id === query.spelbord) ?? null;
  // En läsning ger både kedjan, spelbordets skor och, när en sko är vald, skons bevis.
  const shoeId = chosen && typeof query.sko === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(query.sko) ? query.sko : '';
  const reading = chosen ? await tryAdminRead('admin shared-table-proof', () => readAdminApi(`shared-table-proof?roomId=${encodeURIComponent(chosen.id)}${shoeId ? `&shoeId=${encodeURIComponent(shoeId)}` : ''}`)) : null;
  const proof = chosen ? proofStatus(reading, chosen.id) : null, shoeRows = chosen ? proofShoes(reading, chosen.id) : [], shoe = chosen && shoeId ? shoeProof(reading, chosen.id, shoeId) : null;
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
        {shoeRows.length ? <Rows className="admin-links mt">{shoeRows.map(row => <Row key={row.id} chip={<Badge tone={row.open ? 'info' : ''}>{row.open ? 'Öppen' : 'Stängd'}</Badge>} title={<code>{row.id}</code>} href={row.href}
          action={row.id === shoe?.id ? <Badge tone="ink">Vald</Badge> : <span className="small muted">{row.open ? 'Visa åtagande' : 'Visa bevis'}</span>} />)}</Rows> : <p className="small muted mt">Inga skor har registrerats för spelbordet.</p>}
        {shoeId && !shoe ? <Note tone="warn" className="mt" role="status">Skons bevis kunde inte läsas.</Note> : null}
        {shoe ? <div className="mt">
          <KV items={[['Sko', <code key="id">{shoe.id}</code>], ['Åtagande', <code key="commitment">{shoe.commitment}</code>], ...(shoe.status ? [['Bevis', <Badge key="status" tone={shoe.status.tone}>{shoe.status.label}</Badge>] as [string, React.ReactNode]] : []), ['Rundor', shoe.rounds]]} />
          {shoe.download ? <p className="mt"><a href={shoe.download} download="skobevis.json">Hämta skobeviset (JSON)</a></p> : shoe.open ? null : <p className="small muted mt">Det fullständiga beviset kunde inte hämtas.</p>}
        </div> : null}
        <p className="small muted mt">Ett tekniskt integritetsbevis, inte en spelcertifiering.</p>
      </div> : null}
    </Card>
    <Card title="Verktyg">
      <Rows className="admin-links">{systemTools.map(tool => <Row key={tool.id} title={tool.title} text={tool.text} href={tool.href} action={<span className="small muted">Öppna</span>} />)}</Rows>
    </Card>
  </Page>;
}

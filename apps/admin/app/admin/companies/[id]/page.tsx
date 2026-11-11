import { notFound } from 'next/navigation';
import { Badge, Card, Crumbs, Empty, Note, Page, Row, Rows } from '@/components/portal/ui';
import { COMPANIES_HREF, archivedTables, companyFor, companyLinks, companyStatus, tableCards } from '@/components/admin/admin-companies.mjs';
import { DemoLinkButton } from '@/components/admin/demo-link-button';
import { demoTables } from '@/components/admin/demo-link-flow.mjs';
import { NewTableButton } from '@/components/admin/new-table-button';
import { TableCardControls, TableRemove } from '@/components/admin/table-card-controls';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { administration } = await readAdminCatalog();
  const company = companyFor(administration, (await params).id);
  if (!company) notFound();
  const tables = tableCards(administration, company);
  const status = companyStatus();
  const dealerNames = Object.fromEntries(administration.dealers.map(dealer => [dealer.id, dealer.name]));
  const rooms = tables.map(table => ({ id: table.id, name: table.name }));
  const archived = archivedTables(company);
  return <Page eyebrow={<Crumbs items={[{ label: 'Bolag', href: COMPANIES_HREF }, { label: company.name }]} />} title={<>{company.name}<Badge tone={status.tone} dot>{status.label}</Badge></>}
    actions={<><DemoLinkButton company={{ id: company.id, slug: company.slug, name: company.name }} tables={demoTables(administration, company.id)} />
      <NewTableButton company={{ id: company.id, slug: company.slug, name: company.name, status: company.status }} /></>}>
    {tables.length ? <div className="room-grid" role="list" aria-label="Spelbord">{tables.map(table => <div role="listitem" key={table.id}><article className="room-card">
      <div className="room-card-body">
        <div className="room-card-text"><div className="strong ellipsis">{table.name}</div><div className="small muted ellipsis">{table.dealer} · {table.game}</div></div>
        <div className="room-card-chips"><Badge tone={table.open ? 'ok' : 'warn'} dot>{table.open ? 'Öppet' : 'Pausat'}</Badge></div>
      </div>
      <div className="table-card-foot">
        {table.warnings.map(warning => <Note tone="warn" key={warning}>{warning}</Note>)}
        <TableCardControls table={table} operatorId={company.id} operatorSlug={company.slug} dealerNames={dealerNames} rooms={rooms} />
      </div>
    </article></div>)}</div> : <Empty title="Inga spelbord än" text="Spelbord som skapas syns här." />}
    {archived.length ? <Card title="Arkiverade spelbord"><p className="small muted">Arkiverade före Ta bort. Ingen spelar på dem, men de håller kvar sin scen. De kan bara tas bort.</p>
      <Rows>{archived.map(table => <Row key={table.id} chip={<Badge>Arkiverat</Badge>} title={table.name} text={table.archived ? `Arkiverat ${table.archived}` : undefined}
        action={<TableRemove operatorId={company.id} roomId={table.id} roomName={table.name} />} />)}</Rows></Card> : null}
    <Card title="Bolaget"><Rows>{companyLinks(company.id).map(link => <Row key={link.label} href={link.href} title={link.label} text={link.text} action={<span aria-hidden="true">→</span>} />)}</Rows></Card>
  </Page>;
}

import { Badge, Btn, Empty, Page, Row, Rows, TechnicalDetails } from '@/components/portal/ui';
import { NEW_COMPANY_HREF, archivedCompanies, companyList, movedPage } from '@/components/admin/admin-companies.mjs';
import { ArchivedCompanyRemove } from '@/components/admin/archived-company-remove';
import { redirect } from 'next/navigation';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminCompaniesPage({ searchParams }: { searchParams?: Promise<{ view?: string | string[] }> }) {
  const moved = movedPage('companies', await searchParams);
  if (moved) redirect(moved);
  const { administration } = await readAdminCatalog();
  const companies = companyList(administration), archived = archivedCompanies(administration);
  return <Page title="Bolag" intro="Ett bolag har spelbord. Ett spelbord är en scen hos bolaget, med språk och insats. Öppna bolaget för att publicera, pausa eller ändra dess spelbord." actions={<Btn href={NEW_COMPANY_HREF} tone="primary">Nytt bolag</Btn>}>
    {companies.length ? <div className="room-grid" role="list" aria-label="Bolag">{companies.map(company => <div role="listitem" key={company.id}>
      <a className="card company-card" href={company.href}>
        <Badge tone={company.status.tone} dot>{company.status.label}</Badge><h2>{company.name}</h2>
        <span className="link-quiet">{company.tables}<span aria-hidden="true"> →</span></span>
      </a>
    </div>)}</div> : <Empty title="Inga bolag än" text="Bolag som skapas syns här." />}
    {archived.length ? <TechnicalDetails title={`Arkiverade (${archived.length})`}>
      <p className="small muted">Bolag som arkiverades tidigare. De är stängda och kan inte öppnas igen, bara tas bort.</p>
      <Rows>{archived.map(company => <Row key={company.id} chip={<Badge>Arkiverat</Badge>} title={company.name}
        text={company.archived ? `Arkiverat ${company.archived}` : undefined} action={<ArchivedCompanyRemove company={{ id: company.id, name: company.name }} />} />)}</Rows>
    </TechnicalDetails> : null}
  </Page>;
}

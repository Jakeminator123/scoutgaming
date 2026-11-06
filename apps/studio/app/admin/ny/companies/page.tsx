import { Badge, Btn, Empty, Page } from '@/components/portal/ui';
import { NEW_COMPANY_HREF, companyList } from '@/components/admin/admin-companies.mjs';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminCompaniesPage() {
  const { administration } = await readAdminCatalog();
  const companies = companyList(administration);
  return <Page title="Bolag" intro="Ett bolag har spelbord. Ett spelbord är en scen hos bolaget, med språk och insats. Öppna bolaget för att publicera, pausa eller ändra dess spelbord." actions={<Btn href={NEW_COMPANY_HREF} tone="primary">Nytt bolag</Btn>}>
    {companies.length ? <div className="room-grid" role="list" aria-label="Bolag">{companies.map(company => <div role="listitem" key={company.id}>
      <a className="card company-card" href={company.href}>
        <Badge tone={company.status.tone} dot>{company.status.label}</Badge><h2>{company.name}</h2>
        <span className="link-quiet">{company.tables}<span aria-hidden="true"> →</span></span>
      </a>
    </div>)}</div> : <Empty title="Inga bolag än" text="Bolag som skapas syns här." />}
  </Page>;
}

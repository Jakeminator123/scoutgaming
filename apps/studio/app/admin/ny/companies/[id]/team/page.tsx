import { notFound } from 'next/navigation';
import { Crumbs, Note, Page } from '@/components/portal/ui';
import { companyFor } from '@/components/admin/admin-companies.mjs';
import { companyCrumbs } from '@/components/admin/company-pages.mjs';
import { CompanyTeamPanel } from '@/components/admin/company-team-panel';
import { readAdminCatalog, readAdminCompanyTeam } from '@/lib/admin-pages';
import { tryAdminRead } from '@/lib/admin-reads';

export const dynamic = 'force-dynamic';

export default async function AdminCompanyTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { administration } = await readAdminCatalog();
  const company = companyFor(administration, (await params).id);
  if (!company) notFound();
  const team = await tryAdminRead('admin/ny company-team', () => readAdminCompanyTeam(company.id));
  return <Page eyebrow={<Crumbs items={companyCrumbs(company, 'Team')} />} title="Team" intro="Medlemmar, roller och inbjudningar. Den sista administratören kan inte stängas av.">
    {team ? <CompanyTeamPanel operator={team.operator} standardRoles={team.standardRoles} /> : <Note tone="danger" role="alert">Teamet kunde inte läsas. Ladda om sidan.</Note>}
  </Page>;
}

import { notFound } from 'next/navigation';
import { Crumbs, Page } from '@/components/portal/ui';
import { companyFor } from '@/components/admin/admin-companies.mjs';
import { allowedModel } from '@/components/admin/company-allowed.mjs';
import { sliceOf } from '@/components/admin/company-allowed-flow.mjs';
import { CompanyAllowedForm } from '@/components/admin/company-allowed-form';
import { companyCrumbs } from '@/components/admin/company-pages.mjs';
import { readAdminCatalog, readAdminSaved } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

// Får använda: bolagets dealers, bakgrunder, bord, nivåer och språk. Adressen /urval står kvar från sidan den ersatte.
export default async function AdminCompanyAllowedPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ administration }, { project }] = await Promise.all([readAdminCatalog(), readAdminSaved()]);
  const company = companyFor(administration, (await params).id);
  const slice = company ? sliceOf(administration, company.id) : null;
  if (!company || !slice) notFound();
  return <Page eyebrow={<Crumbs items={companyCrumbs(company, 'Får använda')} />} title="Får använda"
    intro={`Bocka i det ${company.name} får använda. Spelborden sätts ihop av de här delarna, och spelaren väljer bakgrund och bord bland dem.`}>
    <CompanyAllowedForm operatorId={company.id} model={allowedModel({ administration, project, company })} slice={slice} />
  </Page>;
}

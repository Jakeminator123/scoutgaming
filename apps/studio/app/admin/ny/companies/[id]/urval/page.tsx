import { notFound } from 'next/navigation';
import { Crumbs, Page } from '@/components/portal/ui';
import { companyFor } from '@/components/admin/admin-companies.mjs';
import { companyCrumbs, sceneChoices, selectionStart } from '@/components/admin/company-pages.mjs';
import { CompanySelectionForm } from '@/components/admin/company-selection-form';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminCompanySelectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { administration } = await readAdminCatalog();
  const company = companyFor(administration, (await params).id);
  if (!company) notFound();
  return <Page eyebrow={<Crumbs items={companyCrumbs(company, 'Dealers och scener')} />} title="Dealers och scener" intro={`Välj vad ${company.name} får använda. Dealers följer med scenerna.`}>
    <CompanySelectionForm operatorId={company.id} scenes={sceneChoices(administration, company)} start={selectionStart(company)} />
  </Page>;
}

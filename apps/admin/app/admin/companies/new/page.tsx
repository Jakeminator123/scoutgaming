import { Crumbs, Page } from '@/components/portal/ui';
import { COMPANIES_HREF } from '@/components/admin/admin-companies.mjs';
import { CompanyNewForm } from '@/components/admin/company-new-form';
import { adminSession } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminNewCompanyPage() {
  await adminSession();
  return <Page eyebrow={<Crumbs items={[{ label: 'Bolag', href: COMPANIES_HREF }, { label: 'Nytt bolag' }]} />} title="Nytt bolag" intro="Skapa bolaget och bocka sedan i vad det får använda.">
    <CompanyNewForm />
  </Page>;
}

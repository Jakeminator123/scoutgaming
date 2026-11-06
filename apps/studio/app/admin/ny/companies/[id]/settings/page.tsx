import { notFound } from 'next/navigation';
import { Crumbs, Page } from '@/components/portal/ui';
import { companyFor } from '@/components/admin/admin-companies.mjs';
import { companyCrumbs, standardTables } from '@/components/admin/company-pages.mjs';
import { CompanySettingsCards } from '@/components/admin/company-settings-cards';
import { readAdminCatalog } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminCompanySettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { administration } = await readAdminCatalog();
  const company = companyFor(administration, (await params).id);
  if (!company) notFound();
  return <Page eyebrow={<Crumbs items={companyCrumbs(company, 'Inställningar')} />} title="Inställningar">
    <CompanySettingsCards company={{ id: company.id, slug: company.slug, name: company.name }} tables={standardTables(administration, company)} />
  </Page>;
}

import { Btn, Page } from '@/components/portal/ui';
import { COMPANIES_HREF } from '@/components/admin/admin-companies.mjs';

export default function AdminCompanyMissing() {
  return <Page title="Bolaget finns inte här" intro="Det är borttaget, arkiverat eller så stämmer inte adressen." actions={<Btn href={COMPANIES_HREF}>Till Bolag</Btn>} />;
}

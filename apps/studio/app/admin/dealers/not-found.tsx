import { Btn, Page } from '@/components/portal/ui';
import { DEALERS_HREF } from '@/components/admin/dealer-page.mjs';

export default function AdminDealerMissing() {
  return <Page title="Dealern finns inte här" intro="Den är borttagen eller så stämmer inte adressen." actions={<Btn href={DEALERS_HREF}>Till Dealers</Btn>} />;
}

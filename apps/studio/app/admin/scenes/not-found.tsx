import { Btn, Page } from '@/components/portal/ui';
import { SCENES_HREF } from '@/components/admin/dealer-page.mjs';

export default function AdminSceneMissing() {
  return <Page title="Scenen finns inte här" intro="Den är borttagen eller så stämmer inte adressen." actions={<Btn href={SCENES_HREF}>Till Scener</Btn>} />;
}

'use client';

import { Btn, Page } from '@/components/portal/ui';

// Next kräver en klientkomponent här, och filen ligger utanför [id] eftersom plattformen bara släpper igenom
// page-filer under dynamiska mappar. Felet kom från servern, så sidan laddas om.
export default function AdminDealersError() {
  return <Page title="Dealers kunde inte läsas" intro="Inget har ändrats. Försök igen om en stund." actions={<Btn onClick={() => window.location.reload()}>Läs in igen</Btn>} />;
}

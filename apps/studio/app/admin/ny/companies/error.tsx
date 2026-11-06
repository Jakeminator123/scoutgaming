'use client';

import { Btn, Page } from '@/components/portal/ui';

// Next kräver en klientkomponent här. Skalet står kvar när katalogen inte går att läsa. Felet kom från servern,
// så sidan laddas om i stället för att bara rita om klienten.
export default function AdminCompaniesError() {
  return <Page title="Bolagen kunde inte läsas" intro="Inget har ändrats. Försök igen om en stund." actions={<Btn onClick={() => window.location.reload()}>Läs in igen</Btn>} />;
}

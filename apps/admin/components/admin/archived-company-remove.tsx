'use client';

// Ta bort för ett arkiverat bolag i bolagslistan. Samma flöde, dialog och serverkontroll som bolagets Inställningar
// (company-settings-flow.mjs): kontrollen först, och Ta bort skickar kontrollens token. Beskedet står kvar på raden.
import { useState, useSyncExternalStore } from 'react';
import { Btn, Note } from '../portal/ui';
import { CompanyRemovalDialog } from './company-settings-cards';
import { createCompanyRemoval } from './company-settings-flow.mjs';

export function ArchivedCompanyRemove({ company }: { company: { id: string; name: string } }) {
  const [flow] = useState(() => createCompanyRemoval({ company }));
  const { removed } = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  if (removed) return <Note tone="accent" role="status">{removed}</Note>;
  return <>
    <Btn tone="danger" small aria-haspopup="dialog" onClick={() => void flow.open()}>Ta bort</Btn>
    <CompanyRemovalDialog flow={flow} company={company} />
  </>;
}

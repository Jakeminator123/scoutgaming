'use client';

// Ny scen på Scener. En scen skapas alltid vid ett spelbord: här väljs dealern, och sedan tar Sätt vid bord
// (dealer-table-button.tsx) bolag och bakgrund och gör scenen och spelbordet i ett steg.
import { useState } from 'react';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { DealerTableButton } from './dealer-table-button';
import { Pick } from './new-table-button';

type SceneDealer = { id: string; name: string };

export function NewSceneButton({ dealers }: { dealers: SceneDealer[] }) {
  const [open, setOpen] = useState(false), [dealerId, setDealerId] = useState(''), [chosen, setChosen] = useState<SceneDealer | null>(null);
  const dealer = dealers.find(row => row.id === dealerId) ?? null;
  return <>
    <Btn tone="primary" onClick={() => setOpen(true)}>Ny scen</Btn>
    <ConfirmDialog open={open && !chosen} danger={false} title="Ny scen" description="En scen är en dealer med en bakgrund och ett bord. Välj dealer här. Bolag och bakgrund väljer du i nästa steg."
      confirmLabel={dealers.length ? 'Fortsätt' : undefined} confirmDisabled={!dealer} onConfirm={() => setChosen(dealer)} onCancel={() => setOpen(false)}>
      {dealers.length ? <Pick id="new-scene-dealer" label="Dealer" value={dealerId} disabled={false} options={[['', 'Välj dealer'] as const, ...dealers.map(row => [row.id, row.name] as const)]} onChange={setDealerId} />
        : <Note tone="warn" role="status">Det finns ingen dealer än. Skapa en under Dealers med Ny dealer.</Note>}
    </ConfirmDialog>
    {chosen ? <DealerTableButton key={chosen.id} dealerId={chosen.id} name={chosen.name} start onClosed={() => { setChosen(null); setOpen(false); }} /> : null}
  </>;
}

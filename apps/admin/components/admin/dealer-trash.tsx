'use client';

// Dealerpapperskorgen: dealers som lagts undan före Ta bort (Q7) och avbrutna borttagningar. Ta bort en i taget med Admins
// vanliga dialog, eller Töm papperskorgen: samma serverkontroll för varje dealer, en i taget (material-bulk-remove.tsx).
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DeleteButton } from '../../client/admin/components/studio/delete-dialog';
import { Btn } from '../portal/ui';
import { MaterialBulkRemove } from './material-bulk-remove';
import { ToolSurface } from './tool-surface';

export type TrashDealer = { id: string; name: string };
const NOUN = ['dealer', 'dealers'] as const;

export function DealerTrash({ dealers, revision }: { dealers: TrashDealer[]; revision: string }) {
  const router = useRouter(), [open, setOpen] = useState(false);
  const target = (dealer: TrashDealer) => ({ dealerId: dealer.id, expectedRevision: revision, active: false });
  return <>
    <p className="small muted">Dealers som lagts undan. Inget spelbord visar dem. Ta bort tar dealern och dess klipp; det går inte att ångra.</p>
    <div className="actions"><Btn small onClick={() => setOpen(true)} data-action="empty-dealer-trash">Töm papperskorgen ({dealers.length})</Btn></div>
    <ul className="admin-trash-list">{dealers.map(dealer => <li key={dealer.id} className="actions">
      <span>{dealer.name}</span>
      <ToolSurface><DeleteButton kind="dealer" name={dealer.name} target={target(dealer)} onDeleted={() => router.refresh()} /></ToolSurface>
    </li>)}</ul>
    <MaterialBulkRemove open={open} title="Töm papperskorgen?" kind="dealer" noun={NOUN} remaining={[]} blocked={[]}
      entries={dealers.map(dealer => ({ key: dealer.id, name: dealer.name, target: target(dealer) }))} onClose={() => setOpen(false)} />
  </>;
}

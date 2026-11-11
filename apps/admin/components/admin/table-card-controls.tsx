'use client';

// Spelbordets kort i Admin: bakgrund, bord, nivå och språk med Spara och publicera (components/table-card.tsx, samma
// kort som Partnerportalens spelbord), spelbordets publicering av ändringar gjorda på annat håll, öppna eller pausa,
// Partnerportalen och Ta bort.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DeleteButton } from './tools/delete-dialog';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { AdminTableCard } from '../table-card';
import { TablePublish, type TablePublishProps } from './table-publish-card';
import { changeTableState, tableStateAction } from './table-state.mjs';
import { ToolSurface } from './tool-surface';

function TableState({ operatorId, roomId, roomName, open }: { operatorId: string; roomId: string; roomName: string; open: boolean }) {
  const router = useRouter(), action = tableStateAction(open);
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const change = async () => {
    setBusy(true); setError('');
    try { await changeTableState({ operatorId, roomId, state: action.state }); setAsking(false); router.refresh(); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Spelbordet kunde inte ändras.'); }
    finally { setBusy(false); }
  };
  return <>
    <Btn small onClick={() => setAsking(true)}>{action.label}</Btn>
    <ConfirmDialog open={asking} title={`${action.label} ${roomName}`} danger={false} description={action.consequence} confirmLabel={busy ? 'Vänta…' : action.label}
      confirmDisabled={busy} onConfirm={() => void change()} onCancel={() => { setAsking(false); setError(''); }}>
      {error ? <Note tone="danger" role="alert">{error}</Note> : null}
    </ConfirmDialog>
  </>;
}

/** Ta bort spelbordet: dialogen med serverns kontroll först. Bolaget publiceras igen utan spelbordet; ett arkiverat
 *  spelbord (bolagets sida, Arkiverade spelbord) tas bort ur bolagets livscykel på samma sätt. */
export function TableRemove({ operatorId, roomId, roomName }: { operatorId: string; roomId: string; roomName: string }) {
  const router = useRouter();
  return <ToolSurface><DeleteButton kind="room" name={roomName} target={{ id: roomId, operatorId }} onDeleted={() => router.refresh()} /></ToolSurface>;
}

export function TableCardControls({ table, operatorSlug, ...publish }: Omit<TablePublishProps, 'roomId' | 'roomName'> & { operatorSlug: string;
  table: { id: string; name: string; open: boolean; published: boolean; publishable: boolean; pausable: boolean; hint: string; portalHref: string; laneId: string } }) {
  const router = useRouter();
  // Spelbordets publicering jämför med det publicerade: efter kortets Spara och publicera läses den om.
  const [saved, setSaved] = useState(0);
  const room = { operatorId: publish.operatorId, roomId: table.id };
  return <>
    {table.published ? <AdminTableCard operatorId={publish.operatorId} operatorSlug={operatorSlug}
      room={{ id: table.id, name: table.name, state: table.open ? 'live' : 'pending', laneId: table.laneId }}
      onPublished={() => { setSaved(count => count + 1); router.refresh(); }} /> : null}
    {table.publishable ? <TablePublish key={saved} {...publish} roomId={table.id} roomName={table.name} /> : <p className="small muted">{table.hint}</p>}
    <div className="table-card-actions">
      {table.pausable ? <TableState {...room} roomName={table.name} open={table.open} /> : null}
      <Btn href={table.portalHref} small>Öppna i Partnerportalen</Btn>
      <TableRemove {...room} roomName={table.name} />
    </div>
  </>;
}

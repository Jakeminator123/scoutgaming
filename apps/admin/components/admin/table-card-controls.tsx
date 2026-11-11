'use client';

// Spelbordets kort i Admin: spelinställningar, Publicera, öppna eller pausa och Ta bort. Spelinställningarna läses när delen öppnas.
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type SyntheticEvent } from 'react';
import { DeleteButton } from './tools/delete-dialog';
import { createRoomGameConfigController, type RoomGameConfig } from '../../lib/rooms/room-game-config-client.mjs';
import { roomLimitProfiles } from '../../lib/rooms/room-limit-profiles.mjs';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { Pick } from './new-table-button';
import { TablePublish, type TablePublishProps } from './table-publish-card';
import { changeTableState, tableStateAction } from './table-state.mjs';
import { ToolSurface } from './tool-surface';

const LANGUAGES = [['en', 'Engelska'], ['sv', 'Svenska']] as const;
const LIMITS = roomLimitProfiles().map(row => [row.id, `${row.label} · insats ${row.stakes}`] as const);

function TableSettings({ operatorId, roomId, onSaved }: { operatorId: string; roomId: string; onSaved: () => void }) {
  const [controller] = useState(() => createRoomGameConfigController());
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [opened, setOpened] = useState(false);
  useEffect(() => () => controller.cancel(), [controller]);
  const toggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    if (!event.currentTarget.open || opened) return;
    setOpened(true);
    void controller.configure({ operatorId, roomId });
  };
  const save = async () => { if (await controller.save()) onSaved(); };
  const off = state.busy || !state.receipt;
  const edit = (field: keyof RoomGameConfig) => (value: string) => controller.edit(field, value);
  return <details className="tech table-settings" onToggle={toggle}><summary>Spelinställningar</summary>
    <div className="stack">
      <Pick id={`language-${roomId}`} label="Bordsspråk" value={state.fields.language} disabled={off} options={LANGUAGES} onChange={edit('language')} />
      <Pick id={`limit-${roomId}`} label="Insatsprofil" value={state.fields.limitPreset} disabled={off} options={LIMITS} onChange={edit('limitPreset')} />
      <p className="small muted">Spelarna får de sparade valen när spelbordet publiceras. En pågående runda spelas klart som den är.</p>
      {state.error ? <Note tone="danger" role="alert">{state.error}</Note> : null}
      {state.message ? <p className="small muted" role="status">Sparat. Publicera spelbordet så får spelarna valen.</p> : null}
      <div className="table-card-actions">
        <Btn small disabled={off || state.stale} onClick={() => void save()}>{state.busy ? 'Vänta…' : 'Spara'}</Btn>
        {state.stale && opened && !state.busy ? <Btn small tone="ghost" onClick={() => void controller.refresh()}>Läs in igen</Btn> : null}
      </div>
    </div>
  </details>;
}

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

export function TableCardControls({ table, ...publish }: Omit<TablePublishProps, 'roomId' | 'roomName'> & {
  table: { id: string; name: string; open: boolean; publishable: boolean; pausable: boolean; hint: string; portalHref: string } }) {
  // Publicera jämför med det sparade: efter Spara läses det om.
  const [saved, setSaved] = useState(0);
  const room = { operatorId: publish.operatorId, roomId: table.id };
  return <>
    {table.publishable ? <TablePublish key={saved} {...publish} roomId={table.id} roomName={table.name} /> : <p className="small muted">{table.hint}</p>}
    {table.publishable ? <TableSettings {...room} onSaved={() => setSaved(count => count + 1)} /> : null}
    <div className="table-card-actions">
      {table.pausable ? <TableState {...room} roomName={table.name} open={table.open} /> : null}
      <Btn href={table.portalHref} small>Öppna i Partnerportalen</Btn>
      <TableRemove {...room} roomName={table.name} />
    </div>
  </>;
}

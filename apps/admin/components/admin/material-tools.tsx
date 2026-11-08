'use client';

// Material i Admin: uppladdningsrutan och Ta bort. Båda är gamla Admins egna delar med samma anrop
// (layer-library.tsx och delete-dialog.tsx); här står de i verktygsytan, och sidan läses om efteråt.
// Bakgrunder har gamla Admins Skapa med AI bredvid rutan, som i biblioteket; bord väljer spel före uppladdningen.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DeleteButton } from '../../client/admin/components/studio/delete-dialog';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { LayerLibrary } from '../layer-library';
import { MaterialAiLoader, TableGameChoice, type TableGame } from './material-upload-parts';
import { Note } from '../portal/ui';
import { ToolSurface } from './tool-surface';

export type MaterialRemoveTarget = { id: string; pathname: string; sha256: string; size: number; expectedRevision: string };

export function MaterialUpload({ role }: { role: 'background' | 'table' }) {
  const router = useRouter();
  const [game, setGame] = useState<TableGame>('blackjack'), [busy, setBusy] = useState(false), [done, setDone] = useState('');
  // Uppladdningen säger att den är klar: förut återställdes bara rutan, och kortet hamnade någonstans i listan (8 nov 2026).
  function registered(project: StudioProject, id: string) {
    const asset = project.layerAssets?.find(row => row.id === id);
    setDone(asset ? `Uppladdad: ${asset.label} (${asset.width} × ${asset.height}). Den står bland ${role === 'background' ? 'bakgrunderna' : 'borden'} nedan. Välj den på en scen, eller tryck Använd i scen på kortet.` : 'Uppladdad.');
    router.refresh();
  }
  return <ToolSurface><div className="grid gap-5">
    {role === 'table' ? <TableGameChoice game={game} disabled={busy} onChange={setGame} /> : null}
    <LayerLibrary role={role} game={game} onBusyChange={value => { setBusy(value); if (value) setDone(''); }} onRegistered={registered} aside={role === 'background' ? <MaterialAiLoader /> : undefined} />
    {done ? <Note tone="accent" role="status">{done}</Note> : null}
  </div></ToolSurface>;
}

/** Kontrollen visar först vilka scener och spelbord som påverkas; servern avgör om något stoppar. */
export function MaterialRemove({ name, target }: { name: string; target: MaterialRemoveTarget }) {
  const router = useRouter();
  return <ToolSurface><DeleteButton kind="material" name={name} target={target} onDeleted={() => router.refresh()} /></ToolSurface>;
}

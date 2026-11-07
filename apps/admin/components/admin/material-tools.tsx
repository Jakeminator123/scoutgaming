'use client';

// Material i Admin: uppladdningsrutan och Ta bort. Båda är gamla Admins egna delar med samma anrop
// (layer-library.tsx och delete-dialog.tsx); här står de i verktygsytan, och sidan läses om efteråt.
// Bakgrunder har gamla Admins Skapa med AI bredvid rutan, som i biblioteket; bord väljer spel före uppladdningen.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DeleteButton } from '../../client/admin/components/studio/delete-dialog';
import { LayerLibrary } from '../layer-library';
import { MaterialAiLoader, TableGameChoice, type TableGame } from './material-upload-parts';
import { ToolSurface } from './tool-surface';

export type MaterialRemoveTarget = { id: string; pathname: string; sha256: string; size: number; expectedRevision: string };

export function MaterialUpload({ role }: { role: 'background' | 'table' }) {
  const router = useRouter();
  const [game, setGame] = useState<TableGame>('blackjack'), [busy, setBusy] = useState(false);
  return <ToolSurface><div className="grid gap-5">
    {role === 'table' ? <TableGameChoice game={game} disabled={busy} onChange={setGame} /> : null}
    <LayerLibrary role={role} game={game} onBusyChange={setBusy} onRegistered={() => router.refresh()} aside={role === 'background' ? <MaterialAiLoader /> : undefined} />
  </div></ToolSurface>;
}

/** Kontrollen visar först vilka scener och spelbord som påverkas; servern avgör om något stoppar. */
export function MaterialRemove({ name, target }: { name: string; target: MaterialRemoveTarget }) {
  const router = useRouter();
  return <ToolSurface><DeleteButton kind="material" name={name} target={target} onDeleted={() => router.refresh()} /></ToolSurface>;
}

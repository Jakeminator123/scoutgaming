'use client';

// Återställ alla scener till standarden på Scener: varje scen vars bord eller bordets plats avviker får standardbordet på
// sin uppmätta plats (scene-edit.mjs withScenesReset); ett bord med standardens mått behåller sitt utseende och får bara platsen och sparas i ett steg. Bara utkastet sparas; spelborden får
// ändringen när bolaget publicerar dem, som i dag.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createStudioClient } from '../../client/admin/lib/connected-studio.mjs';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { sceneStandardQuery, withScenesReset } from './scene-edit.mjs';
import { readSceneStandards } from './scene-editor';

const client = createStudioClient();
const listed = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} och ${names.at(-1)}` : names[0] ?? '';

export function ResetScenesButton({ scenes }: { scenes: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  async function reset() {
    setBusy(true); setError(''); setNotice('');
    try {
      const { project } = await client.load(), standards: Record<string, unknown> = {}, tables: Record<string, unknown> = {};
      for (const scene of scenes) {
        const lane = project.lanes?.find(row => row.id === scene.id);
        if (!lane) continue;
        const { dealerId, tableId } = sceneStandardQuery(lane);
        try { const read = dealerId ? await readSceneStandards(dealerId, scene.id, tableId) : null; standards[scene.id] = read?.standard ?? null; tables[scene.id] = read?.table ?? null; }
        catch { standards[scene.id] = null; }
      }
      const result = withScenesReset(project, scenes, standards, tables);
      if (result.done.length) await client.save(result.project);
      setNotice([result.done.length ? `${listed(result.done)} följer nu standardens bord. Spelborden får ändringen när de publiceras.` : '',
        result.failed.length ? `${listed(result.failed)} gick inte: dealern har inget uppmätt standardbord.` : ''].filter(Boolean).join(' '));
      setOpen(false); router.refresh();
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Scenerna kunde inte återställas. Inget sparades.'); }
    finally { setBusy(false); }
  }
  return <div className="stack">
    <div><Btn onClick={() => setOpen(true)} disabled={busy}>Återställ alla scener till standarden</Btn></div>
    <ConfirmDialog open={open} danger={false} title="Återställ alla scener till standarden"
      description={`Bord och bordets plats sätts till standarden på ${scenes.length === 1 ? 'en scen' : `${scenes.length} scener`}: ${listed(scenes.map(scene => scene.name))}. Ett annat bord byts mot standardbordet; ett bord med standardens mått behåller sitt utseende och får bara platsen. Bakgrunden ändras inte. Spelborden får ändringen när de publiceras.`}
      confirmLabel={busy ? 'Vänta…' : 'Återställ'} confirmDisabled={busy} onConfirm={() => void reset()} onCancel={() => setOpen(false)} />
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}
    {notice ? <Note tone="accent" role="status">{notice}</Note> : null}
  </div>;
}

'use client';

// Använd i scen på ett materialkort: välj scen, så sätts bakgrunden eller bordet där och sparas (material-scene-use.mjs).
// Inget publiceras; dialogen säger det och länkar till bolaget där spelbordet publiceras.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createStudioClient } from '../../client/admin/lib/connected-studio.mjs';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { putMaterialInScene, sceneUseTargets, type SceneUseChoices } from './material-scene-use.mjs';
import { Pick } from './new-table-button';
import { readTableChoice } from './scene-editor';

const client = createStudioClient();
type Done = { scene: string; changed: boolean; href: string; companies: { name: string; href: string }[] };

export function MaterialSceneUse({ id, name, role, choices }: { id: string; name: string; role: 'background' | 'table'; choices: SceneUseChoices }) {
  const router = useRouter();
  const targets = sceneUseTargets(choices, { id, role });
  const [open, setOpen] = useState(false), [sceneId, setSceneId] = useState(''), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [done, setDone] = useState<Done | null>(null);
  if (!targets.length) return null;
  const what = role === 'background' ? 'Bakgrunden' : 'Bordet', scene = targets.find(row => row.id === sceneId) ?? null;
  const close = () => { if (!busy) { setOpen(false); setError(''); setDone(null); setSceneId(''); } };
  async function save() {
    if (!scene || busy) return;
    setBusy(true); setError('');
    try {
      const result = await putMaterialInScene({ client, readPlacement: readTableChoice, sceneId: scene.id, material: { id, role } });
      setDone({ scene: scene.name, changed: result.changed, href: scene.href, companies: scene.companies });
      if (result.changed) router.refresh();
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Scenen kunde inte sparas. Inget ändrades.'); }
    finally { setBusy(false); }
  }
  return <>
    <Btn small onClick={() => setOpen(true)} data-action="use-in-scene">Använd i scen</Btn>
    <ConfirmDialog open={open} danger={false} title={`Använd ${name} i en scen`} cancelLabel={done ? 'Stäng' : 'Avbryt'}
      description={done ? undefined : `${what} sätts i scenen du väljer och sparas. Inget publiceras.`}
      confirmLabel={done ? undefined : busy ? 'Vänta…' : 'Spara'} confirmDisabled={busy || !scene || scene.current} onConfirm={() => void save()} onCancel={close}>
      {done ? <Note tone="accent" role="status">
        {done.changed ? `Sparat i ${done.scene}.` : `${done.scene} har redan ${role === 'background' ? 'bakgrunden' : 'bordet'}.`}{' '}
        {done.companies.length ? done.companies.map(company => <a key={company.href} href={company.href}>Publicera spelbordet för att visa ändringen{done.companies.length > 1 ? ` (${company.name})` : ''}</a>)
          : <>Inget spelbord visar scenen än. <a href={done.href}>Öppna scenen</a></>}
      </Note> : <>
        <Pick id={`use-${id}`} label="Scen" value={sceneId} disabled={busy}
          options={[['', 'Välj scen'] as const, ...targets.map(row => [row.id, row.current ? `${row.name} · har den redan` : row.name, row.current] as const)]} onChange={setSceneId} />
        {role === 'table' ? <p className="small muted">Bara scener vars dealer bordet är uppmätt för står här. Bordet hamnar på sin uppmätta plats.</p> : null}
        {error ? <Note tone="danger" role="alert">{error}</Note> : null}
      </>}
    </ConfirmDialog>
  </>;
}

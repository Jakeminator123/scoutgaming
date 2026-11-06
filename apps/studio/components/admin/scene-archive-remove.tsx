'use client';

// Ta bort på ett arkivkort: kontrollen körs när knappen trycks, och bekräftelsen visar vad den kom fram till.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { checkSceneRemoval, removalConsequences, removeScene } from './scene-archive.mjs';

type Plan = { requires: { code: string; text: string }[]; keeps: string[]; source: string | null; token: string };

export function SceneArchiveRemove({ dealerId, versionId, name }: { dealerId: string; versionId: string; name: string }) {
  const router = useRouter(), scene = { dealerId, versionId };
  const [open, setOpen] = useState(false), [plan, setPlan] = useState<Plan | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const problem = (value: unknown) => setError(value instanceof Error ? value.message : 'Scenen kunde inte tas bort.');
  const start = async () => {
    setOpen(true); setPlan(null); setError(''); setBusy(true);
    try { setPlan(await checkSceneRemoval(scene)); } catch (value) { problem(value); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!plan) return;
    setBusy(true); setError('');
    try { await removeScene(scene, plan.token); setOpen(false); router.refresh(); }
    catch (value) { problem(value); setPlan(null); }
    finally { setBusy(false); }
  };
  const blocked = Boolean(plan?.requires.length);
  return <>
    <Btn small tone="ghost" onClick={() => void start()}>Ta bort</Btn>
    <ConfirmDialog open={open} title={`Ta bort ${name}`} description={plan && !blocked ? 'Scenen försvinner ur arkivet och går inte att få tillbaka.' : undefined}
      consequences={plan && !blocked ? removalConsequences(plan) : []} confirmLabel={plan && !blocked ? (busy ? 'Tar bort…' : 'Ta bort') : undefined} confirmDisabled={busy}
      onConfirm={() => void remove()} onCancel={() => setOpen(false)}>
      {busy && !plan ? <p className="small muted" role="status">Kontrollerar vad som pekar på scenen…</p> : null}
      {blocked ? <Note tone="warn" role="status">Scenen kan inte tas bort: {plan?.requires.map(row => row.text).join(' ')}</Note> : null}
      {error ? <Note tone="danger" role="alert">{error}</Note> : null}
    </ConfirmDialog>
  </>;
}

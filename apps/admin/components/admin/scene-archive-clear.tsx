'use client';

// Töm arkivet: alla dealers sparade scener på en gång. Kontrollen säger hur många som tas bort och vilka som blir kvar
// och varför; bekräftelsen skickar kontrollens token (scene-archive.mjs).
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { archiveClearView, checkArchiveClear, clearArchive } from './scene-archive.mjs';

type Plan = { removed: { dealerId: string; dealerName: string; id: string; title: string }[];
  kept: { dealerName: string; title: string; requires: { code: string; text: string }[] }[]; token: string };

export function SceneArchiveClear() {
  const router = useRouter();
  const [open, setOpen] = useState(false), [plan, setPlan] = useState<Plan | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const problem = (value: unknown) => setError(value instanceof Error ? value.message : 'Arkivet kunde inte tömmas.');
  const start = async () => {
    setOpen(true); setPlan(null); setError(''); setBusy(true);
    try { setPlan(await checkArchiveClear()); } catch (value) { problem(value); } finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!plan) return;
    setBusy(true); setError('');
    try { await clearArchive(plan.token); setOpen(false); router.refresh(); }
    catch (value) { problem(value); setPlan(null); }
    finally { setBusy(false); }
  };
  const view = archiveClearView(plan);
  return <>
    <Btn small onClick={() => void start()} data-action="clear-archive">Töm arkivet</Btn>
    <ConfirmDialog open={open} title="Töm arkivet" description={plan ? view.summary : undefined} consequences={view.consequences}
      confirmLabel={plan && view.ready ? (busy ? 'Tar bort…' : 'Töm arkivet') : undefined} confirmDisabled={busy} onConfirm={() => void confirm()} onCancel={() => setOpen(false)}>
      {busy && !plan ? <p className="small muted" role="status">Kontrollerar arkivet…</p> : null}
      {view.kept.length ? <div className="material-consequence warn"><p className="material-consequence-label">Blir kvar</p>
        <ul>{view.kept.map((row: string) => <li key={row}>{row}</li>)}</ul></div> : null}
      {error ? <Note tone="danger" role="alert">{error}</Note> : null}
    </ConfirmDialog>
  </>;
}

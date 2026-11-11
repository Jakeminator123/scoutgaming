'use client';

// Ta bort på ett material som är sparat hos en dealer: kontrollen körs när knappen trycks, och bekräftelsen säger vilka
// sparade scener i Arkivet som följer med (scene-archive.mjs). Medan dialogen är öppen startar ingen städkörning, och
// efter ett fel kontrollerar Kontrollera igen på nytt med en ny token (lib/pending-deletions.mjs).
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { holdCleanup } from './lib/pending-deletions.mjs';
import { checkDealerMaterialRemoval, dealerMaterialConsequences, removeDealerMaterial } from './scene-archive.mjs';

type Plan = { requires: { code: string; text: string }[]; archive: { versionId: string; name: string; action: string }[]; token: string };

export function DealerMaterialRemove({ dealerId, materialId, name }: { dealerId: string; materialId: string; name: string }) {
  const router = useRouter(), target = { dealerId, materialId };
  const [open, setOpen] = useState(false), [plan, setPlan] = useState<Plan | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => open ? holdCleanup() : undefined, [open]);
  const problem = (value: unknown) => setError(value instanceof Error ? value.message : 'Materialet kunde inte tas bort.');
  const start = async () => {
    setOpen(true); setPlan(null); setError(''); setBusy(true);
    try { setPlan(await checkDealerMaterialRemoval(target)); } catch (value) { problem(value); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!plan) return;
    setBusy(true); setError('');
    try { await removeDealerMaterial(target, plan.token); setOpen(false); router.refresh(); }
    catch (value) { problem(value); setPlan(null); }
    finally { setBusy(false); }
  };
  const blocked = Boolean(plan?.requires.length);
  return <>
    <Btn small onClick={() => void start()}>Ta bort</Btn>
    <ConfirmDialog open={open} title={`Ta bort ${name}`} description={plan && !blocked ? 'Materialet försvinner och går inte att få tillbaka.' : undefined}
      consequences={plan && !blocked ? dealerMaterialConsequences(plan) : []} confirmLabel={plan && !blocked ? (busy ? 'Tar bort…' : 'Ta bort') : undefined} confirmDisabled={busy}
      onConfirm={() => void remove()} onCancel={() => setOpen(false)}>
      {busy && !plan ? <p className="small muted" role="status">Kontrollerar vad som använder materialet…</p> : null}
      {blocked ? <Note tone="warn" role="status">Materialet kan inte tas bort: {plan?.requires.map(row => row.text).join(' ')}</Note> : null}
      {error ? <Note tone="danger" role="alert">{error}</Note> : null}
      {error && !busy && !plan ? <div className="actions"><Btn small onClick={() => void start()}>Kontrollera igen</Btn></div> : null}
    </ConfirmDialog>
  </>;
}

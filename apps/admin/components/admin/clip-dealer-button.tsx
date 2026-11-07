'use client';

// Ny dealer med egna klipp på Dealers: bara namnet, sedan dealerns klippuppladdning. Logiken ligger i clip-dealer-flow.mjs.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Btn, ConfirmDialog, Note, TechnicalDetails } from '../portal/ui';
import { clipDealerView, createClipDealer } from './clip-dealer-flow.mjs';

export function ClipDealerButton() {
  const [flow] = useState(() => createClipDealer());
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const view = clipDealerView(state), { plan } = view;
  useEffect(() => { if (view.href) window.location.assign(view.href); }, [view.href]);
  const confirmLabel = state.created ? undefined : state.pending ? (state.busy ? 'Kontrollerar…' : 'Kontrollera') : state.busy ? 'Skapar…' : 'Skapa dealer';
  const confirm = () => { if (state.pending) void flow.check(); else void flow.create(); };
  return <>
    <Btn onClick={() => void flow.open()}>Ny dealer med egna klipp</Btn>
    <ConfirmDialog open={state.open} danger={false} title="Ny dealer med egna klipp" description="Ge dealern ett namn. Sedan laddar du upp klippen du har filmat."
      cancelLabel={state.pending ? 'Stäng' : 'Avbryt'} confirmLabel={confirmLabel} confirmDisabled={state.pending ? state.busy : !view.canCreate} onConfirm={confirm} onCancel={() => flow.close()}>
      <div className="stack">
        <div className="field"><label htmlFor="clip-dealer-name">Dealerns namn</label>
          <input id="clip-dealer-name" className="input" autoFocus value={state.name} maxLength={120} placeholder="Till exempel Saga" disabled={view.locked}
            onChange={event => flow.change(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void flow.create(); } }} /></div>
        {state.loading ? <p className="small muted" role="status">Läser dealerlistan…</p> : null}
        {state.loadError && !state.pending ? <Note tone="danger" role="alert">{state.loadError} <Btn small onClick={() => void flow.reload()}>Läs in igen</Btn></Note> : null}
        {plan.stop ? <Note tone="warn" role="status">{plan.stop}</Note> : null}
        {state.error ? <Note tone="warn" role="alert">{state.error}</Note> : null}
        {state.created ? <Note tone="accent" role="status">{state.created.label} är sparad. Öppnar klippen…</Note> : null}
        <TechnicalDetails items={plan.id ? [['Dealer-id', plan.id]] : []} />
      </div>
    </ConfirmDialog>
  </>;
}
